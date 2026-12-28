import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../App";
import { getSafePostAuthPath } from "./authErrorHandling";
import type { PublicUser } from "./auth.types";
import {
  authKeys,
  createAppQueryClient,
  privateKeys,
} from "../../lib/query/client";

const SAMPLE_USER: PublicUser = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Aarav Sharma",
  email: "aarav@example.com",
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function renderApp(
  initialEntries: string[] = ["/"],
  queryClient: QueryClient = createAppQueryClient()
) {
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...result, queryClient };
}

describe("Authentication and session management", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows bootstrap pending screen without flashing protected content", async () => {
    let resolveMe!: (value: Response) => void;
    const mePromise = new Promise<Response>((resolve) => {
      resolveMe = resolve;
    });

    vi.stubGlobal("fetch", vi.fn().mockReturnValue(mePromise));

    renderApp(["/"]);

    expect(screen.getByText("Checking your session...")).toBeInTheDocument();
    expect(screen.queryByText("Today's readings")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Welcome back" })
    ).not.toBeInTheDocument();

    resolveMe(
      jsonResponse(
        { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
        401
      )
    );

    expect(
      await screen.findByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();
  });

  it("distinguishes network failures during bootstrap from confirmed logout and allows retry", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network down"))
      .mockResolvedValueOnce(jsonResponse({ user: SAMPLE_USER }, 200));

    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    renderApp(["/"]);

    expect(
      await screen.findByRole("heading", { name: "Session check unavailable" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Welcome back" })
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByRole("heading", { name: /Harsh|Aarav/ })
    ).toBeInTheDocument();
    const authMeCalls = fetchMock.mock.calls.filter(
      ([input]) => input === "/api/auth/me"
    );
    expect(authMeCalls).toHaveLength(2);
  });

  it("redirects authenticated users away from /login and /register", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ user: SAMPLE_USER }, 200))
    );

    renderApp(["/login"]);

    expect(
      await screen.findByRole("heading", { name: /Aarav/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Welcome back" })
    ).not.toBeInTheDocument();
  });

  it("validates login form, toggles password visibility, prevents duplicate submits, and preserves input on error", async () => {
    let resolveLogin!: (value: Response) => void;
    const loginPromise = new Promise<Response>((resolve) => {
      resolveLogin = resolve;
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
          401
        )
      )
      .mockReturnValueOnce(loginPromise);

    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    renderApp(["/login"]);

    expect(
      await screen.findByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();

    // Client validation prevents empty submission
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Email is required.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const emailInput = screen.getByLabelText("Email");
    const passwordInput = screen.getByLabelText("Password");
    expect(emailInput).toHaveAttribute("autocomplete", "email");
    expect(passwordInput).toHaveAttribute("autocomplete", "current-password");

    // Password visibility toggle
    expect(passwordInput).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(passwordInput).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(passwordInput).toHaveAttribute("type", "password");

    await user.type(emailInput, "aarav@example.com");
    await user.type(passwordInput, "wrong-password-1");

    // Pending state and duplicate submit prevention
    const submitBtn = screen.getByRole("button", { name: "Sign in" });
    await user.click(submitBtn);
    expect(screen.getByRole("button", { name: "Signing in..." })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Signing in..." }));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Backend 401 preserves inputs and displays alert
    resolveLogin(
      jsonResponse(
        {
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Invalid email or password.",
            requestId: "req-401",
          },
        },
        401
      )
    );

    expect(
      await screen.findByText("Invalid email or password.")
    ).toBeInTheDocument();
    expect(screen.getByText(/INVALID_CREDENTIALS/)).toBeInTheDocument();
    expect(emailInput).toHaveValue("aarav@example.com");
    expect(passwordInput).toHaveValue("wrong-password-1");
  });

  it("validates registration rules (min length, 72-byte UTF-8 cap) and maps backend field errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
          401
        )
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            error: {
              code: "EMAIL_ALREADY_EXISTS",
              message: "An account with this email already exists.",
              field: "email",
            },
          },
          409
        )
      )
      .mockResolvedValueOnce(jsonResponse({ user: SAMPLE_USER }, 201));

    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    renderApp(["/register"]);

    expect(
      await screen.findByRole("heading", { name: "Create your account" })
    ).toBeInTheDocument();

    const nameInput = screen.getByLabelText("Full name");
    const emailInput = screen.getByLabelText("Email");
    const passwordInput = screen.getByLabelText("Password");

    expect(nameInput).toHaveAttribute("autocomplete", "name");
    expect(emailInput).toHaveAttribute("autocomplete", "email");
    expect(passwordInput).toHaveAttribute("autocomplete", "new-password");

    // Test 72-byte UTF-8 limit with 20 4-byte emoji chars (80 bytes)
    await user.type(nameInput, "Aarav Sharma");
    await user.type(emailInput, "aarav@example.com");
    await user.type(passwordInput, "😀".repeat(20));
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByText("Password cannot exceed 72 UTF-8 bytes.")
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Replace with valid passphrase (preserving spaces) -> backend returns 409 on email
    await user.clear(passwordInput);
    await user.type(passwordInput, "  calm morning walk  ");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByText("An account with this email already exists.")
    ).toBeInTheDocument();
    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    // Inputs remain intact
    expect(passwordInput).toHaveValue("  calm morning walk  ");

    // Fix email and succeed
    await user.clear(emailInput);
    await user.type(emailInput, "new.aarav@example.com");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByRole("heading", { name: /Aarav/ })
    ).toBeInTheDocument();
  });

  it("cancels and clears private queries on logout and redirects to /login", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse({ user: SAMPLE_USER }, 200);
      }
      if (url === "/api/auth/logout") {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({}, 404);
    });

    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    const queryClient = createAppQueryClient();

    // Seed private query cache and spy on cancelQueries/removeQueries
    queryClient.setQueryData([...privateKeys.all, "readings"], [
      { id: "r1", glucoseValue: 110 },
    ]);
    const cancelSpy = vi.spyOn(queryClient, "cancelQueries");
    const removeSpy = vi.spyOn(queryClient, "removeQueries");

    renderApp(["/"], queryClient);

    expect(
      await screen.findByRole("heading", { name: /Aarav/ })
    ).toBeInTheDocument();
    expect(
      queryClient.getQueryData([...privateKeys.all, "readings"])
    ).toBeDefined();

    // Open desktop account menu and click Log out
    await user.click(screen.getByRole("button", { name: /Aarav/i }));
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));

    expect(
      await screen.findByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();

    expect(cancelSpy).toHaveBeenCalledWith({ queryKey: privateKeys.all });
    expect(removeSpy).toHaveBeenCalledWith({ queryKey: privateKeys.all });
    expect(
      queryClient.getQueryData([...privateKeys.all, "readings"])
    ).toBeUndefined();
    expect(queryClient.getQueryData(authKeys.session())).toBeNull();
  });

  it("does not clear session when logout fails with a network error", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return jsonResponse({ user: SAMPLE_USER }, 200);
      }
      if (url === "/api/auth/logout") {
        throw new TypeError("Network failure");
      }
      return jsonResponse({}, 404);
    });

    vi.stubGlobal("fetch", fetchMock);
    const postSpy = vi.fn();
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        addEventListener() {}
        removeEventListener() {}
        postMessage(data: unknown) {
          postSpy(data);
        }
        close() {}
      }
    );
    const user = userEvent.setup();
    const queryClient = createAppQueryClient();
    queryClient.setQueryData([...privateKeys.all, "readings"], [{ id: "r1" }]);

    renderApp(["/"], queryClient);

    expect(
      await screen.findByRole("heading", { name: /Aarav/ })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Aarav/i }));
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));

    expect(await screen.findByText("Logout failed")).toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(authKeys.session())).toEqual(SAMPLE_USER);
    expect(
      queryClient.getQueryData([...privateKeys.all, "readings"])
    ).toEqual([{ id: "r1" }]);
  });

  it("clears private queries when session loss (401) is confirmed on refetch", async () => {
    let authCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        authCalls += 1;
        if (authCalls === 1) {
          return jsonResponse({ user: SAMPLE_USER }, 200);
        }
        return jsonResponse(
          { error: { code: "UNAUTHORIZED", message: "Session expired." } },
          401
        );
      }
      if (url === "/api/readings") {
        return jsonResponse({ readings: [] }, 200);
      }
      if (url.startsWith("/api/reports/daily")) {
        return jsonResponse(
          {
            report: {
              type: "daily",
              selectedDate: "2026-12-29",
              startDate: "2026-12-29",
              endDate: "2026-12-29",
              unit: "mg/dL",
              highest: null,
              lowest: null,
              average: null,
              count: 0,
              readings: [],
            },
          },
          200
        );
      }
      return jsonResponse({}, 404);
    });

    vi.stubGlobal("fetch", fetchMock);
    const queryClient = createAppQueryClient();
    queryClient.setQueryData([...privateKeys.all, "reports"], { count: 4 });

    renderApp(["/"], queryClient);

    expect(
      await screen.findByRole("heading", { name: /Aarav/ })
    ).toBeInTheDocument();

    // Simulate background or triggered session revalidation returning 401
    await queryClient.refetchQueries({ queryKey: authKeys.session() });

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Welcome back" })
      ).toBeInTheDocument();
    });

    expect(
      queryClient.getQueryData([...privateKeys.all, "reports"])
    ).toBeUndefined();
  });

  it("synchronizes session changes across tabs via BroadcastChannel without leaking user data or broadcasting failed logouts", async () => {
    const ALPHA: PublicUser = {
      ...SAMPLE_USER,
      id: "alpha-id",
      name: "Alpha User",
      email: "alpha@example.com",
    };
    const BETA: PublicUser = {
      ...SAMPLE_USER,
      id: "beta-id",
      name: "Beta User",
      email: "beta@example.com",
    };

    const channels = new Map<string, Set<MockBroadcastChannel>>();
    const postedMessages: unknown[] = [];

    class MockBroadcastChannel {
      readonly name: string;
      private readonly listeners = new Set<(event: MessageEvent) => void>();

      constructor(name: string) {
        this.name = name;
        let set = channels.get(name);
        if (!set) {
          set = new Set();
          channels.set(name, set);
        }
        set.add(this);
      }

      addEventListener(_type: string, listener: (event: MessageEvent) => void) {
        this.listeners.add(listener);
      }

      removeEventListener(
        _type: string,
        listener: (event: MessageEvent) => void
      ) {
        this.listeners.delete(listener);
      }

      postMessage(data: unknown) {
        postedMessages.push(data);
        const peers = channels.get(this.name);
        if (!peers) return;
        for (const peer of peers) {
          if (peer !== this) {
            for (const listener of peer.listeners) {
              listener({ data } as MessageEvent);
            }
          }
        }
      }

      close() {
        channels.get(this.name)?.delete(this);
      }
    }

    vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);

    let activeCookieUser: PublicUser | null = ALPHA;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return activeCookieUser
          ? jsonResponse({ user: activeCookieUser }, 200)
          : jsonResponse(
              { error: { code: "UNAUTHORIZED", message: "Signed out" } },
              401
            );
      }
      if (url === "/api/auth/logout") {
        activeCookieUser = null;
        return new Response(null, { status: 204 });
      }
      if (url === "/api/auth/login") {
        activeCookieUser = BETA;
        return jsonResponse({ user: BETA }, 200);
      }
      if (url === "/api/readings") {
        return jsonResponse({ readings: [] }, 200);
      }
      if (url.startsWith("/api/reports/daily")) {
        return jsonResponse(
          {
            report: {
              type: "daily",
              selectedDate: "2026-12-29",
              startDate: "2026-12-29",
              endDate: "2026-12-29",
              unit: "mg/dL",
              highest: null,
              lowest: null,
              average: null,
              count: activeCookieUser?.id === ALPHA.id ? 1 : 0,
              readings: [],
            },
          },
          200
        );
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    const tab1Client = createAppQueryClient();
    const tab2Client = createAppQueryClient();
    tab2Client.setQueryData(privateKeys.readings(ALPHA.id), [
      { id: "alpha-reading", glucoseValue: 111 },
    ]);

    const tab1 = render(
      <QueryClientProvider client={tab1Client}>
        <MemoryRouter initialEntries={["/"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const tab2 = render(
      <QueryClientProvider client={tab2Client}>
        <MemoryRouter initialEntries={["/"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      await within(tab1.container).findByRole("heading", { name: /Alpha/ })
    ).toBeInTheDocument();
    expect(
      await within(tab2.container).findByRole("heading", { name: /Alpha/ })
    ).toBeInTheDocument();

    // Tab 1 logs out -> broadcasts minimal message (no user info/tokens) -> Tab 2 conceals Alpha and goes to /login
    await user.click(
      within(tab1.container).getByRole("button", { name: /Alpha/i })
    );
    await user.click(
      within(tab1.container).getByRole("menuitem", { name: "Log out" })
    );

    expect(
      await within(tab2.container).findByRole("heading", {
        name: "Welcome back",
      })
    ).toBeInTheDocument();
    expect(
      tab2Client.getQueryData(privateKeys.readings(ALPHA.id))
    ).toBeUndefined();

    // Tab 1 logs in as Beta -> Tab 2 revalidates /me and displays Beta
    await user.type(
      within(tab1.container).getByLabelText("Email"),
      "beta@example.com"
    );
    await user.type(
      within(tab1.container).getByLabelText("Password"),
      "beta-passphrase-1"
    );
    await user.click(
      within(tab1.container).getByRole("button", { name: "Sign in" })
    );

    expect(
      await within(tab2.container).findByRole("heading", { name: /Beta/ })
    ).toBeInTheDocument();
    expect(within(tab2.container).queryByText(/Alpha/)).not.toBeInTheDocument();

    // Cross-tab messages contain no sensitive fields
    for (const msg of postedMessages) {
      const serialized = JSON.stringify(msg);
      expect(serialized).not.toContain("alpha");
      expect(serialized).not.toContain("beta");
      expect(serialized).not.toContain("111");
      expect(msg).toMatchObject({ type: "session-changed" });
    }
  });

  it("prevents delayed bootstrap responses from restoring superseded identities", async () => {
    const ALPHA: PublicUser = {
      ...SAMPLE_USER,
      id: "alpha-id",
      name: "Alpha Slow",
    };
    const BETA: PublicUser = {
      ...SAMPLE_USER,
      id: "beta-id",
      name: "Beta Fresh",
    };

    const listeners = new Set<(event: MessageEvent) => void>();
    class MockBroadcastChannel {
      addEventListener(_type: string, listener: (event: MessageEvent) => void) {
        listeners.add(listener);
      }
      removeEventListener(
        _type: string,
        listener: (event: MessageEvent) => void
      ) {
        listeners.delete(listener);
      }
      postMessage() {}
      close() {}
    }
    vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);

    let resolveSlowAlpha!: (res: Response) => void;
    let meCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/auth/me") {
          meCount += 1;
          if (meCount === 1) {
            return new Promise<Response>((resolve) => {
              resolveSlowAlpha = resolve;
            });
          }
          return jsonResponse({ user: BETA }, 200);
        }
        if (url === "/api/readings") {
          return jsonResponse({ readings: [] }, 200);
        }
        if (url.startsWith("/api/reports/daily")) {
          return jsonResponse(
            {
              report: {
                type: "daily",
                selectedDate: "2026-12-29",
                startDate: "2026-12-29",
                endDate: "2026-12-29",
                unit: "mg/dL",
                highest: null,
                lowest: null,
                average: null,
                count: 0,
                readings: [],
              },
            },
            200
          );
        }
        return jsonResponse({}, 404);
      })
    );

    const queryClient = createAppQueryClient();
    renderApp(["/"], queryClient);

    await waitFor(() => expect(resolveSlowAlpha).toBeTypeOf("function"));

    // Simulate external session change while initial /me is still pending
    for (const listener of listeners) {
      listener({
        data: { type: "session-changed", sourceTabId: "other-tab" },
      } as MessageEvent);
    }

    // Resolve the superseded Alpha bootstrap response afterward
    resolveSlowAlpha(jsonResponse({ user: ALPHA }, 200));

    expect(
      await screen.findByRole("heading", { name: /Beta/ })
    ).toBeInTheDocument();
    expect(queryClient.getQueryData(authKeys.session())).toEqual(BETA);
  });

  it("preserves pathname, search parameters, and hash across login redirect and rejects unsafe paths", async () => {
    expect(
      getSafePostAuthPath({
        from: {
          pathname: "/reports",
          search: "?type=previous-month&date=2026-10-15",
          hash: "#summary",
        },
      })
    ).toBe("/reports?type=previous-month&date=2026-10-15#summary");
    expect(getSafePostAuthPath({ from: { pathname: "//evil.com" } })).toBe("/");
    expect(getSafePostAuthPath({ from: { pathname: "/\\evil" } })).toBe("/");
    expect(getSafePostAuthPath({ from: { pathname: "/login" } })).toBe("/");
    expect(getSafePostAuthPath({ from: { pathname: "/LOGIN" } })).toBe("/");
    expect(getSafePostAuthPath({ from: { pathname: "/login/" } })).toBe("/");
    expect(getSafePostAuthPath({ from: { pathname: "/Login///" } })).toBe("/");
    expect(getSafePostAuthPath({ from: { pathname: "/register" } })).toBe("/");
    expect(getSafePostAuthPath({ from: { pathname: "/REGISTER/" } })).toBe("/");
    expect(getSafePostAuthPath({ from: { pathname: "/register/" } })).toBe("/");

    let loggedIn = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/auth/me") {
          return loggedIn
            ? jsonResponse({ user: SAMPLE_USER }, 200)
            : jsonResponse(
                { error: { code: "UNAUTHORIZED", message: "Auth required" } },
                401
              );
        }
        if (url === "/api/auth/login") {
          loggedIn = true;
          return jsonResponse({ user: SAMPLE_USER }, 200);
        }
        if (url === "/api/readings") {
          return jsonResponse({ readings: [] }, 200);
        }
        if (url.startsWith("/api/reports/")) {
          return jsonResponse(
            {
              report: {
                type: "previous-month",
                selectedDate: "2026-10-15",
                startDate: "2026-09-01",
                endDate: "2026-09-30",
                unit: "mg/dL",
                highest: 200,
                lowest: 100,
                average: 150.0,
                count: 2,
              },
            },
            200
          );
        }
        return jsonResponse({}, 404);
      })
    );

    function LocationProbe() {
      const loc = useLocation();
      return (
        <div data-testid="location-probe">
          {`${loc.pathname}${loc.search}${loc.hash}`}
        </div>
      );
    }

    const user = userEvent.setup();
    const queryClient = createAppQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          initialEntries={["/reports?type=previous-month&date=2026-10-15#top"]}
        >
          <LocationProbe />
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      await screen.findByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Email"), "aarav@example.com");
    await user.type(screen.getByLabelText("Password"), "calm-morning-walk");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByRole("heading", {
        name: "Previous month · September 2026",
      })
    ).toBeInTheDocument();
    expect(screen.getByTestId("location-probe")).toHaveTextContent(
      "/reports?type=previous-month&date=2026-10-15#top"
    );
  });

  it("reconciles superseded login completion via /api/auth/me without overwriting authoritative cookie session", async () => {
    const ALPHA: PublicUser = {
      ...SAMPLE_USER,
      id: "alpha-c1",
      name: "Alpha Delayed",
      email: "alpha.c1@example.com",
    };
    const BETA: PublicUser = {
      ...SAMPLE_USER,
      id: "beta-c1",
      name: "Beta Active",
      email: "beta.c1@example.com",
    };

    const listeners = new Set<(event: MessageEvent) => void>();
    const posted: unknown[] = [];
    class MockBroadcastChannel {
      addEventListener(_type: string, listener: (event: MessageEvent) => void) {
        listeners.add(listener);
      }
      removeEventListener(
        _type: string,
        listener: (event: MessageEvent) => void
      ) {
        listeners.delete(listener);
      }
      postMessage(data: unknown) {
        posted.push(data);
      }
      close() {}
    }
    vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);

    let activeCookieUser: PublicUser | null = null;
    let resolveAlphaLogin!: (res: Response) => void;
    let resolveReconcileMe: ((res: Response) => void) | null = null;
    let holdReconcileMe = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/auth/me") {
          if (holdReconcileMe) {
            return new Promise<Response>((resolve) => {
              resolveReconcileMe = resolve;
            });
          }
          return activeCookieUser
            ? jsonResponse({ user: activeCookieUser }, 200)
            : jsonResponse(
                { error: { code: "UNAUTHORIZED", message: "Auth required" } },
                401
              );
        }
        if (url === "/api/auth/login") {
          return new Promise<Response>((resolve) => {
            resolveAlphaLogin = resolve;
          });
        }
        if (url === "/api/readings") {
          return jsonResponse({ readings: [] }, 200);
        }
        if (url.startsWith("/api/reports/daily")) {
          return jsonResponse(
            {
              report: {
                type: "daily",
                selectedDate: "2026-12-29",
                startDate: "2026-12-29",
                endDate: "2026-12-29",
                unit: "mg/dL",
                highest: null,
                lowest: null,
                average: null,
                count: 0,
                readings: [],
              },
            },
            200
          );
        }
        return jsonResponse({}, 404);
      })
    );

    const user = userEvent.setup();
    const queryClient = createAppQueryClient();
    renderApp(["/login"], queryClient);

    expect(
      await screen.findByRole("heading", { name: "Welcome back" })
    ).toBeInTheDocument();

    // 1. Alpha sign-in initiated and held pending
    await user.type(screen.getByLabelText("Email"), ALPHA.email);
    await user.type(screen.getByLabelText("Password"), "alpha-passphrase-1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(resolveAlphaLogin).toBeTypeOf("function"));

    // 2. Another tab establishes Beta session -> notifies this tab
    activeCookieUser = BETA;
    for (const listener of listeners) {
      listener({
        data: { type: "session-changed", sourceTabId: "tab-2" },
      } as MessageEvent);
    }

    // 3. Original tab revalidates via /api/auth/me and displays Beta
    expect(
      await screen.findByRole("heading", { name: /Beta/ })
    ).toBeInTheDocument();

    // 4. Older Alpha login response completes while Beta is active -> holds reconcile /me to check loading concealment
    holdReconcileMe = true;
    resolveAlphaLogin(jsonResponse({ user: ALPHA }, 200));

    // Must conceal private views while authoritative identity is unresolved (not flash Alpha or keep Beta)
    expect(
      await screen.findByText("Checking your session...")
    ).toBeInTheDocument();
    expect(screen.queryByText(/Alpha/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Beta/)).not.toBeInTheDocument();

    // Server cookie is Beta -> reconcile /me resolves Beta and restores Beta
    holdReconcileMe = false;
    await waitFor(() => expect(resolveReconcileMe).toBeTypeOf("function"));
    resolveReconcileMe!(jsonResponse({ user: BETA }, 200));

    expect(
      await screen.findByRole("heading", { name: /Beta/ })
    ).toBeInTheDocument();
    expect(queryClient.getQueryData(authKeys.session())).toEqual(BETA);
    expect(posted.length).toBeGreaterThanOrEqual(1);
  });

  it("reconciles superseded register and logout completions via /api/auth/me", async () => {
    const ALPHA: PublicUser = {
      ...SAMPLE_USER,
      id: "alpha-reg",
      name: "Alpha Reg",
    };
    const BETA: PublicUser = {
      ...SAMPLE_USER,
      id: "beta-reg",
      name: "Beta Cookie",
    };

    const listeners = new Set<(event: MessageEvent) => void>();
    class MockBroadcastChannel {
      addEventListener(_type: string, listener: (event: MessageEvent) => void) {
        listeners.add(listener);
      }
      removeEventListener(
        _type: string,
        listener: (event: MessageEvent) => void
      ) {
        listeners.delete(listener);
      }
      postMessage() {}
      close() {}
    }
    vi.stubGlobal("BroadcastChannel", MockBroadcastChannel);

    let activeCookieUser: PublicUser | null = null;
    let resolveRegister!: (res: Response) => void;
    let resolveLogout!: (res: Response) => void;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/auth/me") {
          return activeCookieUser
            ? jsonResponse({ user: activeCookieUser }, 200)
            : jsonResponse(
                { error: { code: "UNAUTHORIZED", message: "Auth required" } },
                401
              );
        }
        if (url === "/api/auth/register") {
          return new Promise<Response>((resolve) => {
            resolveRegister = resolve;
          });
        }
        if (url === "/api/auth/logout") {
          return new Promise<Response>((resolve) => {
            resolveLogout = resolve;
          });
        }
        if (url === "/api/readings") {
          return jsonResponse({ readings: [] }, 200);
        }
        if (url.startsWith("/api/reports/daily")) {
          return jsonResponse(
            {
              report: {
                type: "daily",
                selectedDate: "2026-12-29",
                startDate: "2026-12-29",
                endDate: "2026-12-29",
                unit: "mg/dL",
                highest: null,
                lowest: null,
                average: null,
                count: 0,
                readings: [],
              },
            },
            200
          );
        }
        return jsonResponse({}, 404);
      })
    );

    const user = userEvent.setup();
    const queryClient = createAppQueryClient();
    renderApp(["/register"], queryClient);

    expect(
      await screen.findByRole("heading", { name: "Create your account" })
    ).toBeInTheDocument();

    // Start registration, then external Beta login supersedes it
    await user.type(screen.getByLabelText("Full name"), "Alpha Reg");
    await user.type(screen.getByLabelText("Email"), "alpha.reg@example.com");
    await user.type(screen.getByLabelText("Password"), "alpha-passphrase-1");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(resolveRegister).toBeTypeOf("function"));

    activeCookieUser = BETA;
    for (const listener of listeners) {
      listener({
        data: { type: "session-changed", sourceTabId: "tab-2" },
      } as MessageEvent);
    }
    expect(
      await screen.findByRole("heading", { name: /Beta/ })
    ).toBeInTheDocument();

    // Superseded register finishes, but cookie was actually overwritten by ALPHA -> reconciles to ALPHA
    activeCookieUser = ALPHA;
    resolveRegister(jsonResponse({ user: ALPHA }, 201));
    expect(
      await screen.findByRole("heading", { name: /Alpha/ })
    ).toBeInTheDocument();

    // Now start logout as Alpha -> superseded by external Beta login -> delayed logout resolves while Beta cookie remains -> reconciles to Beta
    await user.click(screen.getByRole("button", { name: /Alpha/i }));
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));
    await waitFor(() => expect(resolveLogout).toBeTypeOf("function"));

    activeCookieUser = BETA;
    for (const listener of listeners) {
      listener({
        data: { type: "session-changed", sourceTabId: "tab-2" },
      } as MessageEvent);
    }
    expect(
      await screen.findByRole("heading", { name: /Beta/ })
    ).toBeInTheDocument();

    // Delayed logout completes without clearing Beta cookie -> stays Beta via /api/auth/me
    resolveLogout(new Response(null, { status: 204 }));
    await waitFor(() => {
      expect(queryClient.getQueryData(authKeys.session())).toEqual(BETA);
    });
    expect(
      await screen.findByRole("heading", { name: /Beta/ })
    ).toBeInTheDocument();
  });
});
