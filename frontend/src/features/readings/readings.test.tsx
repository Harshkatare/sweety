import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../App";
import { getTodayIST, shiftCalendarDate } from "../../lib/date/ist";
import { authKeys, createAppQueryClient, privateKeys } from "../../lib/query/client";
import { bumpSessionEpoch } from "../../lib/query/sessionLifecycle";
import type { PublicUser } from "../auth/auth.types";
import { getSlotSortIndex } from "./readings.chart";
import { useCreateReadingMutation, useReadingsHistoryQuery } from "./readings.hooks";
import {
  READING_SLOTS,
  type DailyReport,
  type Reading,
  type ReadingSlot,
} from "./readings.types";

const SAMPLE_USER: PublicUser = {
  id: "user-111",
  name: "Harsh Katare",
  email: "harsh.synthetic@example.com",
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function buildDailyReportFromList(
  readings: readonly Reading[],
  selectedDate: string
): DailyReport {
  const dayReadings = readings.filter((r) => r.date === selectedDate);
  if (dayReadings.length === 0) {
    return {
      type: "daily",
      selectedDate,
      startDate: selectedDate,
      endDate: selectedDate,
      unit: "mg/dL",
      highest: null,
      lowest: null,
      average: null,
      count: 0,
      readings: [],
    };
  }
  const values = dayReadings.map((r) => r.glucoseValue);
  const sum = values.reduce((acc, v) => acc + v, 0);
  return {
    type: "daily",
    selectedDate,
    startDate: selectedDate,
    endDate: selectedDate,
    unit: "mg/dL",
    highest: Math.max(...values),
    lowest: Math.min(...values),
    average: Number((sum / values.length).toFixed(1)),
    count: dayReadings.length,
    readings: [...dayReadings],
  };
}

function renderWithApi(
  initialPath: string,
  initialReadings: Reading[] = [],
  options: {
    readonly failCreateWith?: { status: number; error: Record<string, unknown> };
    readonly failFetch?: boolean;
  } = {}
) {
  let store = [...initialReadings];
  const todayIst = getTodayIST();
  const queryClient = createAppQueryClient();

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();

    if (url === "/api/auth/me") {
      return jsonResponse({ user: SAMPLE_USER }, 200);
    }

    if (options.failFetch) {
      throw new TypeError("Network unreachable");
    }

    if (
      (url === "/api/readings" || url.startsWith("/api/readings?")) &&
      method === "GET"
    ) {
      const parsed = new URL(url, "http://localhost");
      const rawPage = parsed.searchParams.get("page");
      const rawLimit = parsed.searchParams.get("limit");
      const dateParam = parsed.searchParams.get("date");
      const slotParam = parsed.searchParams.get("slot");

      const sorted = [...store].sort((a, b) => {
        if (a.date !== b.date) {
          return a.date > b.date ? -1 : 1;
        }
        return getSlotSortIndex(a.slot) - getSlotSortIndex(b.slot);
      });

      const filtered = sorted.filter((item) => {
        if (dateParam && item.date !== dateParam) {
          return false;
        }
        if (slotParam && item.slot !== slotParam) {
          return false;
        }
        return true;
      });

      if (rawPage !== null || rawLimit !== null) {
        const page = rawPage !== null ? Number(rawPage) : 1;
        const limit = rawLimit !== null ? Number(rawLimit) : 10;
        const total = filtered.length;
        const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
        const offset = (page - 1) * limit;
        const pageReadings = filtered.slice(offset, offset + limit);

        return jsonResponse(
          {
            readings: pageReadings,
            pagination: { page, limit, total, totalPages },
          },
          200
        );
      }

      return jsonResponse({ readings: filtered }, 200);
    }

    if (url === "/api/readings" && method === "POST") {
      if (options.failCreateWith) {
        return jsonResponse(
          { error: options.failCreateWith.error },
          options.failCreateWith.status
        );
      }
      const body = JSON.parse(String(init?.body)) as {
        date: string;
        slot: Reading["slot"];
        glucoseValue: number;
      };
      const created: Reading = {
        id: `reading-${store.length + 1}`,
        userId: SAMPLE_USER.id,
        date: body.date,
        slot: body.slot,
        glucoseValue: body.glucoseValue,
        createdAt: "2026-12-28T01:00:00.000Z",
        updatedAt: "2026-12-28T01:00:00.000Z",
      };
      store = [created, ...store];
      return jsonResponse({ reading: created }, 201);
    }

    if (url.startsWith("/api/readings/") && method === "GET") {
      const id = decodeURIComponent(url.replace("/api/readings/", ""));
      const found = store.find((r) => r.id === id);
      return found
        ? jsonResponse({ reading: found }, 200)
        : jsonResponse(
            { error: { code: "READING_NOT_FOUND", message: "Reading not found." } },
            404
          );
    }

    if (url.startsWith("/api/readings/") && method === "PATCH") {
      const id = decodeURIComponent(url.replace("/api/readings/", ""));
      const body = JSON.parse(String(init?.body)) as Partial<
        Pick<Reading, "date" | "slot" | "glucoseValue">
      >;
      const index = store.findIndex((r) => r.id === id);
      if (index === -1) {
        return jsonResponse(
          { error: { code: "READING_NOT_FOUND", message: "Reading not found." } },
          404
        );
      }
      const updated: Reading = {
        ...store[index]!,
        ...body,
        updatedAt: "2026-12-28T02:00:00.000Z",
      };
      store[index] = updated;
      return jsonResponse({ reading: updated }, 200);
    }

    if (url.startsWith("/api/readings/") && method === "DELETE") {
      const id = decodeURIComponent(url.replace("/api/readings/", ""));
      store = store.filter((r) => r.id !== id);
      return new Response(null, { status: 204 });
    }

    if (url.startsWith("/api/reports/daily")) {
      const parsed = new URL(url, "http://localhost");
      const date = parsed.searchParams.get("date") ?? todayIst;
      return jsonResponse(
        { report: buildDailyReportFromList(store, date) },
        200
      );
    }

    return jsonResponse({}, 404);
  });

  vi.stubGlobal("fetch", fetchMock);

  const rendered = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );

  return { ...rendered, fetchMock, queryClient, todayIst };
}

describe("M4.2 Dashboard and Readings", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("validates reading form rules, submits clean payloads, and shows backend conflict errors while preserving input", async () => {
    const { fetchMock, todayIst } = renderWithApi("/", [], {
      failCreateWith: {
        status: 409,
        error: {
          code: "DUPLICATE_SLOT",
          message: "You already have an After lunch reading for this date.",
          field: "slot",
        },
      },
    });
    const user = userEvent.setup();

    await screen.findByRole("button", { name: "Add reading" });
    await user.click(screen.getByRole("button", { name: "Add reading" }));

    const dialog = await screen.findByRole("dialog", { name: "Add reading" });
    const valueInput = within(dialog).getByLabelText("Glucose value (mg/dL)");
    const dateInput = within(dialog).getByLabelText("Date");
    const slotSelect = within(dialog).getByLabelText("Reading slot");

    // Defaults to selected dashboard date
    expect(dateInput).toHaveValue(todayIst);

    // Blank value -> BR-01
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));
    expect(
      await within(dialog).findByText("Please enter a glucose value.")
    ).toBeInTheDocument();

    // Decimal / out-of-range -> BR-02
    await user.type(valueInput, "120.5");
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));
    expect(
      await within(dialog).findByText(
        "Value must be a whole number between 40 and 600 mg/dL."
      )
    ).toBeInTheDocument();

    await user.clear(valueInput);
    await user.type(valueInput, "601");
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));
    expect(
      await within(dialog).findByText(
        "Value must be between 40 and 600 mg/dL."
      )
    ).toBeInTheDocument();

    // Future date rejected
    const tomorrow = shiftCalendarDate(todayIst, 1);
    await user.clear(dateInput);
    await user.type(dateInput, tomorrow);
    await user.clear(valueInput);
    await user.type(valueInput, "142");
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));
    expect(
      await within(dialog).findByText("Date cannot be in the future.")
    ).toBeInTheDocument();

    // Valid inputs hit POST /api/readings and display backend 409 on slot while keeping dialog open and preserving inputs
    await user.clear(dateInput);
    await user.type(dateInput, todayIst);
    await user.selectOptions(slotSelect, "After lunch");
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));

    expect(
      await within(dialog).findByText(
        "You already have an After lunch reading for this date."
      )
    ).toBeInTheDocument();
    expect(valueInput).toHaveValue("142");
    expect(slotSelect).toHaveValue("After lunch");
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    // Payload never includes immutable fields
    const postCall = fetchMock.mock.calls.find(
      ([u, i]) => u === "/api/readings" && i?.method === "POST"
    );
    const sentBody = JSON.parse(String(postCall?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(sentBody).toEqual({
      date: todayIst,
      slot: "After lunch",
      glucoseValue: 142,
    });
    expect(sentBody).not.toHaveProperty("id");
    expect(sentBody).not.toHaveProperty("userId");

    // Escape closes dialog
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("creates a reading from Overview, invalidates caches, and updates dashboard statistics", async () => {
    const { queryClient } = renderWithApi("/", []);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const user = userEvent.setup();

    expect(await screen.findByText("0 / 4")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Add reading" }));
    const dialog = await screen.findByRole("dialog", { name: "Add reading" });

    await user.type(
      within(dialog).getByLabelText("Glucose value (mg/dL)"),
      "128"
    );
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(await screen.findByText("1 / 4")).toBeInTheDocument();
    expect(screen.getByText("128.0")).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: privateKeys.readings(SAMPLE_USER.id),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: privateKeys.reports(SAMPLE_USER.id),
    });
  });

  it("updates labels accurately when a historical date is selected and preserves date in quick-report links", async () => {
    const todayIst = getTodayIST();
    const historicalDate = shiftCalendarDate(todayIst, -2);
    const prevDate = shiftCalendarDate(todayIst, -1);

    const initialReadings: Reading[] = [
      {
        id: "r-hist",
        userId: SAMPLE_USER.id,
        date: historicalDate,
        slot: "Morning (fasting)",
        glucoseValue: 96,
        createdAt: "2026-12-26T01:00:00.000Z",
        updatedAt: "2026-12-26T01:00:00.000Z",
      },
      {
        id: "r-today",
        userId: SAMPLE_USER.id,
        date: todayIst,
        slot: "After breakfast",
        glucoseValue: 130,
        createdAt: "2026-12-28T01:00:00.000Z",
        updatedAt: "2026-12-28T01:00:00.000Z",
      },
      {
        id: "r-prev",
        userId: SAMPLE_USER.id,
        date: prevDate,
        slot: "Morning (fasting)",
        glucoseValue: 110,
        createdAt: "2026-12-27T01:00:00.000Z",
        updatedAt: "2026-12-27T01:00:00.000Z",
      },
    ];

    renderWithApi("/", initialReadings);
    const user = userEvent.setup();

    // Today shows comparison vs. yesterday (130.0 - 110.0 = +20.0)
    expect(await screen.findByText("+20.0 vs. yesterday")).toBeInTheDocument();

    const datePicker = screen.getByLabelText("Select dashboard date");
    fireEvent.change(datePicker, { target: { value: historicalDate } });

    // Historical labels do not say "today" or "Today's readings"
    expect(
      await screen.findByText(/Glucose overview for /)
    ).toBeInTheDocument();
    expect(screen.queryByText("Today's readings")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Selected day" })
    ).toBeInTheDocument();
    expect(await screen.findByText("96.0")).toBeInTheDocument();

    // Quick report links preserve selected date contract for M4.3
    const dailyLink = screen.getByRole("link", { name: /Daily report/i });
    expect(dailyLink).toHaveAttribute(
      "href",
      `/reports?type=daily&date=${encodeURIComponent(historicalDate)}`
    );
  });

  it("supports filtering, editing, and delete confirmation with detail cache cleanup on Readings page", async () => {
    const todayIst = getTodayIST();
    const yesterday = shiftCalendarDate(todayIst, -1);

    const initialReadings: Reading[] = [
      {
        id: "r-1",
        userId: SAMPLE_USER.id,
        date: todayIst,
        slot: "Morning (fasting)",
        glucoseValue: 95,
        createdAt: "2026-12-28T01:00:00.000Z",
        updatedAt: "2026-12-28T01:00:00.000Z",
      },
      {
        id: "r-2",
        userId: SAMPLE_USER.id,
        date: yesterday,
        slot: "After lunch",
        glucoseValue: 142,
        createdAt: "2026-12-27T01:00:00.000Z",
        updatedAt: "2026-12-27T01:00:00.000Z",
      },
    ];

    const { queryClient } = renderWithApi("/readings", initialReadings);
    // Pre-populate a detail cache entry to verify deletion cleans it up
    queryClient.setQueryData(
      privateKeys.readingDetail(SAMPLE_USER.id, "r-2"),
      initialReadings[1]
    );
    const removeSpy = vi.spyOn(queryClient, "removeQueries");
    const user = userEvent.setup();

    expect(
      await screen.findAllByText("Morning (fasting)")
    ).not.toHaveLength(0);

    // Filter by slot
    await user.selectOptions(
      screen.getByLabelText("Filter by slot"),
      "After lunch"
    );
    expect(
      screen.queryByRole("button", {
        name: `Edit Morning (fasting) reading on ${todayIst}`,
      })
    ).not.toBeInTheDocument();

    // Edit reading
    await user.click(
      screen.getByRole("button", {
        name: `Edit After lunch reading on ${yesterday}`,
      })
    );
    const editDialog = await screen.findByRole("dialog", { name: "Edit reading" });
    const editValue = within(editDialog).getByLabelText("Glucose value (mg/dL)");
    await user.clear(editValue);
    await user.type(editValue, "138");
    await user.click(
      within(editDialog).getByRole("button", { name: "Save changes" })
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(await screen.findAllByText(/138/)).not.toHaveLength(0);

    // Delete reading with confirmation
    await user.click(
      screen.getByRole("button", {
        name: `Delete After lunch reading on ${yesterday}`,
      })
    );
    const deleteDialog = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    await user.click(
      within(deleteDialog).getByRole("button", { name: "Delete reading" })
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(removeSpy).toHaveBeenCalledWith({
      queryKey: privateKeys.readingDetail(SAMPLE_USER.id, "r-2"),
    });
    expect(
      queryClient.getQueryData(privateKeys.readingDetail(SAMPLE_USER.id, "r-2"))
    ).toBeUndefined();

    // Clear filter shows empty filter message first, then remaining reading
    expect(
      screen.getByText("No readings match the selected filters")
    ).toBeInTheDocument();
    await user.click(
      screen.getAllByRole("button", { name: "Clear filters" })[0]!
    );
    expect(
      await screen.findByRole("button", {
        name: `Edit Morning (fasting) reading on ${todayIst}`,
      })
    ).toBeInTheDocument();
  });

  it("renders failed-request error state with retry on Readings page", async () => {
    renderWithApi("/readings", [], { failFetch: true });

    expect(
      await screen.findByText("Unable to load readings")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("displays unavailable state rather than 0/4 when Overview daily report request fails", async () => {
    const todayIst = getTodayIST();
    let shouldFail = true;
    const queryClient = createAppQueryClient();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/auth/me") {
          return jsonResponse({ user: SAMPLE_USER }, 200);
        }
        if (url === "/api/readings") {
          return jsonResponse({ readings: [] }, 200);
        }
        if (url.startsWith("/api/reports/daily")) {
          if (shouldFail) {
            return jsonResponse(
              { error: { code: "INTERNAL_ERROR", message: "DB error" } },
              500
            );
          }
          return jsonResponse(
            {
              report: {
                type: "daily",
                selectedDate: todayIst,
                startDate: todayIst,
                endDate: todayIst,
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
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("— / 4")).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.queryByText("0 / 4")).not.toBeInTheDocument();

    // Retry succeeds -> now shows true 0 / 4
    shouldFail = false;
    await user.click(screen.getAllByRole("button", { name: "Retry" })[0]!);
    expect(await screen.findByText("0 / 4")).toBeInTheDocument();
  });

  it("traps Tab and Shift+Tab keyboard focus inside reading form and delete confirmation dialogs", async () => {
    const todayIst = getTodayIST();
    const initialReading: Reading = {
      id: "r-focus-1",
      userId: SAMPLE_USER.id,
      date: todayIst,
      slot: "Morning (fasting)",
      glucoseValue: 105,
      createdAt: "2026-12-28T01:00:00.000Z",
      updatedAt: "2026-12-28T01:00:00.000Z",
    };

    renderWithApi("/readings", [initialReading]);
    const user = userEvent.setup();

    const addButton = await screen.findByRole("button", {
      name: "Add reading",
    });
    addButton.focus();
    await user.click(addButton);

    const formDialog = await screen.findByRole("dialog", {
      name: "Add reading",
    });
    const saveButton = within(formDialog).getByRole("button", {
      name: "Save reading",
    });
    const closeButton = within(formDialog).getByRole("button", {
      name: "Close dialog",
    });

    // Forward Tab from last control wraps to first control inside modal
    saveButton.focus();
    await user.tab();
    expect(document.activeElement).toBe(closeButton);

    // Reverse Shift+Tab from first control wraps back to last control inside modal
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(saveButton);

    // Escape closes dialog and restores trigger focus
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(addButton);

    // Verify DeleteReadingDialog focus containment as well
    await user.click(
      screen.getByRole("button", {
        name: `Delete Morning (fasting) reading on ${todayIst}`,
      })
    );
    const deleteDialog = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    const deleteBtn = within(deleteDialog).getByRole("button", {
      name: "Delete reading",
    });
    const deleteCloseBtn = within(deleteDialog).getByRole("button", {
      name: "Close dialog",
    });

    deleteBtn.focus();
    await user.tab();
    expect(document.activeElement).toBe(deleteCloseBtn);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(deleteBtn);
  });

  it("ignores delayed mutation callbacks after logout and login as another user or re-login as the same user", async () => {
    const USER_A: PublicUser = {
      ...SAMPLE_USER,
      id: "user-A",
      name: "Alpha",
    };
    const USER_B: PublicUser = {
      ...SAMPLE_USER,
      id: "user-B",
      name: "Beta",
    };

    const pendingCreates: ((res: Response) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        return new Promise<Response>((resolve) => {
          pendingCreates.push(resolve);
        });
      })
    );

    const queryClient = createAppQueryClient();
    queryClient.setQueryData(authKeys.session(), USER_A);

    function MutationHarness({ userId }: { readonly userId: string }) {
      const mutation = useCreateReadingMutation(userId);
      return (
        <button
          type="button"
          onClick={() =>
            mutation.mutate({
              date: "2026-12-28",
              slot: "Morning (fasting)",
              glucoseValue: 111,
            })
          }
        >
          Trigger create
        </button>
      );
    }

    const user = userEvent.setup();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <MutationHarness userId={USER_A.id} />
      </QueryClientProvider>
    );

    // Case 1: Start mutation as A -> logout -> login as B -> A's delayed response arrives
    await user.click(screen.getByRole("button", { name: "Trigger create" }));
    expect(pendingCreates).toHaveLength(1);

    bumpSessionEpoch(queryClient);
    queryClient.setQueryData(authKeys.session(), null);
    queryClient.removeQueries({ queryKey: privateKeys.all });
    bumpSessionEpoch(queryClient);
    queryClient.setQueryData(authKeys.session(), USER_B);

    pendingCreates[0]!(
      jsonResponse(
        {
          reading: {
            id: "delayed-a-1",
            userId: USER_A.id,
            date: "2026-12-28",
            slot: "Morning (fasting)",
            glucoseValue: 111,
            createdAt: "2026-12-28T01:00:00.000Z",
            updatedAt: "2026-12-28T01:00:00.000Z",
          },
        },
        201
      )
    );

    await waitFor(() => {
      expect(
        queryClient.getQueryData(
          privateKeys.readingDetail(USER_A.id, "delayed-a-1")
        )
      ).toBeUndefined();
    });
    expect(
      queryClient.getQueryData(
        privateKeys.readingDetail(USER_B.id, "delayed-a-1")
      )
    ).toBeUndefined();

    // Case 2: Start mutation as A -> logout -> re-login as A -> old A mutation resolves later
    view.rerender(
      <QueryClientProvider client={queryClient}>
        <MutationHarness userId={USER_A.id} />
      </QueryClientProvider>
    );
    bumpSessionEpoch(queryClient);
    queryClient.setQueryData(authKeys.session(), USER_A);

    await user.click(screen.getByRole("button", { name: "Trigger create" }));
    expect(pendingCreates).toHaveLength(2);

    // Logout and login again as A (new session epoch)
    bumpSessionEpoch(queryClient);
    queryClient.setQueryData(authKeys.session(), null);
    queryClient.removeQueries({ queryKey: privateKeys.all });
    bumpSessionEpoch(queryClient);
    queryClient.setQueryData(authKeys.session(), USER_A);

    pendingCreates[1]!(
      jsonResponse(
        {
          reading: {
            id: "delayed-a-2",
            userId: USER_A.id,
            date: "2026-12-28",
            slot: "Morning (fasting)",
            glucoseValue: 112,
            createdAt: "2026-12-28T01:00:00.000Z",
            updatedAt: "2026-12-28T01:00:00.000Z",
          },
        },
        201
      )
    );

    await waitFor(() => {
      expect(
        queryClient.getQueryData(
          privateKeys.readingDetail(USER_A.id, "delayed-a-2")
        )
      ).toBeUndefined();
    });
  });

  it("paginates reading history at 10 per page with navigation, visible range, and page reset on filter changes", async () => {
    const todayIst = getTodayIST();
    const initialReadings: Reading[] = [];
    // 14 days * 1 Morning + 9 days * 1 After dinner = 23 readings (3 pages at 10/page).
    for (let i = 0; i < 14; i++) {
      const date = shiftCalendarDate(todayIst, -i);
      initialReadings.push({
        id: `r-m-${i}`,
        userId: SAMPLE_USER.id,
        date,
        slot: "Morning (fasting)",
        glucoseValue: 90 + i,
        createdAt: "2026-12-28T01:00:00.000Z",
        updatedAt: "2026-12-28T01:00:00.000Z",
      });
      if (i < 9) {
        initialReadings.push({
          id: `r-d-${i}`,
          userId: SAMPLE_USER.id,
          date,
          slot: "After dinner",
          glucoseValue: 130 + i,
          createdAt: "2026-12-28T01:00:00.000Z",
          updatedAt: "2026-12-28T01:00:00.000Z",
        });
      }
    }

    const { fetchMock } = renderWithApi("/readings", initialReadings);
    const user = userEvent.setup();

    expect(
      await screen.findByText(/Showing 1–10 of 23 readings/)
    ).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();

    const getNav = () =>
      screen.getByRole("navigation", {
        name: "Reading history pagination",
      });

    expect(
      within(getNav()).getByRole("button", { name: "Previous page" })
    ).toBeDisabled();
    expect(
      within(getNav()).getByRole("button", { name: "Page 1" })
    ).toHaveAttribute("aria-current", "page");

    // Verify paginated request sent page=1&limit=10
    expect(
      fetchMock.mock.calls.some(
        ([u]) => u === "/api/readings?page=1&limit=10"
      )
    ).toBe(true);

    // Navigate to Page 2
    await user.click(within(getNav()).getByRole("button", { name: "Next page" }));
    expect(
      await screen.findByText(/Showing 11–20 of 23 readings/)
    ).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();

    // Navigate to Page 3 (final partial page)
    await user.click(within(getNav()).getByRole("button", { name: "Page 3" }));
    expect(
      await screen.findByText(/Showing 21–23 of 23 readings/)
    ).toBeInTheDocument();
    expect(screen.getByText("Page 3 of 3")).toBeInTheDocument();
    expect(
      within(getNav()).getByRole("button", { name: "Next page" })
    ).toBeDisabled();

    // Navigate back to Page 2 via Previous
    await user.click(
      within(getNav()).getByRole("button", { name: "Previous page" })
    );
    expect(
      await screen.findByText(/Showing 11–20 of 23 readings/)
    ).toBeInTheDocument();

    // Changing slot filter while on Page 2 resets to Page 1 server-side
    await user.selectOptions(
      screen.getByLabelText("Filter by slot"),
      "Morning (fasting)"
    );
    expect(
      await screen.findByText(/Showing 1–10 of 14 readings/)
    ).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();

    // Visit filtered Page 2, then change date filter -> resets to Page 1 server-side
    await user.click(within(getNav()).getByRole("button", { name: "Page 2" }));
    expect(
      await screen.findByText(/Showing 11–14 of 14 readings/)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter by date"), {
      target: { value: todayIst },
    });
    expect(
      await screen.findByText(/Showing 1–1 of 1 reading/)
    ).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();

    // Clear filters resets to Page 1 of unfiltered 23 readings
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(
      await screen.findByText(/Showing 1–10 of 23 readings/)
    ).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
  });

  it("handles out-of-range history pages and deletion of the last item on a page without stranding the user", async () => {
    const todayIst = getTodayIST();
    // 21 readings -> Page 3 has exactly 1 reading (20 days ago).
    const initialReadings: Reading[] = Array.from({ length: 21 }, (_, i) => ({
      id: `r-page-${i}`,
      userId: SAMPLE_USER.id,
      date: shiftCalendarDate(todayIst, -i),
      slot: "Morning (fasting)" as ReadingSlot,
      glucoseValue: 100 + i,
      createdAt: "2026-12-28T01:00:00.000Z",
      updatedAt: "2026-12-28T01:00:00.000Z",
    }));

    renderWithApi("/readings?page=5", initialReadings);
    const user = userEvent.setup();

    expect(
      await screen.findByRole("heading", { name: "Page 5 has no readings" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your matching history has 3 pages \(21 readings\)/)
    ).toBeInTheDocument();

    // Recover from out-of-range page directly to Page 3
    await user.click(screen.getByRole("button", { name: "Go to page 3" }));
    expect(
      await screen.findByText(/Showing 21–21 of 21 readings/)
    ).toBeInTheDocument();

    const lastItemDate = shiftCalendarDate(todayIst, -20);
    await user.click(
      screen.getByRole("button", {
        name: `Delete Morning (fasting) reading on ${lastItemDate}`,
      })
    );
    const deleteDialog = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    await user.click(
      within(deleteDialog).getByRole("button", { name: "Delete reading" })
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Automatically steps back to Page 2 instead of leaving user stranded on empty Page 3
    expect(
      await screen.findByText(/Showing 11–20 of 20 readings/)
    ).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });

  it("invalidates all paginated history queries on mutation and keeps Overview charts using complete unpaginated readings", async () => {
    const todayIst = getTodayIST();
    // 14 readings on days -1..-14 (todayIst itself has no reading yet).
    const initialReadings: Reading[] = Array.from({ length: 14 }, (_, i) => ({
      id: `r-inv-${i}`,
      userId: SAMPLE_USER.id,
      date: shiftCalendarDate(todayIst, -(i + 1)),
      slot: "Morning (fasting)" as ReadingSlot,
      glucoseValue: 95 + i,
      createdAt: "2026-12-28T01:00:00.000Z",
      updatedAt: "2026-12-28T01:00:00.000Z",
    }));

    const { fetchMock, queryClient } = renderWithApi("/readings", initialReadings);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const user = userEvent.setup();

    expect(
      await screen.findByText(/Showing 1–10 of 14 readings/)
    ).toBeInTheDocument();

    // Populate Page 2 cache as well
    await user.click(screen.getByRole("button", { name: "Page 2" }));
    expect(
      await screen.findByText(/Showing 11–14 of 14 readings/)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Page 1" }));
    expect(
      await screen.findByText(/Showing 1–10 of 14 readings/)
    ).toBeInTheDocument();

    // Create a new reading for today
    await user.click(screen.getByRole("button", { name: "Add reading" }));
    const dialog = await screen.findByRole("dialog", { name: "Add reading" });
    await user.type(
      within(dialog).getByLabelText("Glucose value (mg/dL)"),
      "124"
    );
    await user.click(within(dialog).getByRole("button", { name: "Save reading" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: privateKeys.readings(SAMPLE_USER.id),
    });
    expect(
      await screen.findByText(/Showing 1–10 of 15 readings/)
    ).toBeInTheDocument();

    // Navigating to previously cached Page 2 fetches fresh count (11-15 of 15)
    await user.click(screen.getByRole("button", { name: "Page 2" }));
    expect(
      await screen.findByText(/Showing 11–15 of 15 readings/)
    ).toBeInTheDocument();

    // Navigate to Overview and verify unpaginated GET /api/readings is used for multi-day chart
    await user.click(screen.getByRole("link", { name: "Overview" }));
    expect(await screen.findByText("124.0")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "7 Days" }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) => u === "/api/readings")
      ).toBe(true);
    });
  });

  it("clears paginated history caches across session switches and rejects stale delayed responses", async () => {
    const USER_A: PublicUser = {
      ...SAMPLE_USER,
      id: "hist-user-A",
      name: "Alpha History",
    };
    const USER_B: PublicUser = {
      ...SAMPLE_USER,
      id: "hist-user-B",
      name: "Beta History",
    };

    let resolveDelayedA!: (res: Response) => void;
    let activeUser: PublicUser | null = USER_A;

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/readings")) {
          if (activeUser?.id === USER_A.id) {
            return new Promise<Response>((resolve) => {
              resolveDelayedA = resolve;
            });
          }
          return Promise.resolve(
            jsonResponse(
              {
                readings: [
                  {
                    id: "b-1",
                    userId: USER_B.id,
                    date: "2026-12-28",
                    slot: "After dinner",
                    glucoseValue: 131,
                    createdAt: "2026-12-28T01:00:00.000Z",
                    updatedAt: "2026-12-28T01:00:00.000Z",
                  },
                ],
                pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
              },
              200
            )
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      })
    );

    const queryClient = createAppQueryClient();
    queryClient.setQueryData(authKeys.session(), USER_A);
    queryClient.setQueryData(
      privateKeys.readingsHistory(USER_A.id, { page: 2, limit: 10 }),
      {
        readings: [],
        pagination: { page: 2, limit: 10, total: 11, totalPages: 2 },
      }
    );

    function HistoryProbe({ userId }: { readonly userId: string }) {
      const q = useReadingsHistoryQuery(userId, { page: 1, limit: 10 });
      if (q.isPending) {
        return <p>loading</p>;
      }
      return (
        <div>
          {q.data?.readings.map((r) => (
            <span key={r.id}>{r.glucoseValue}</span>
          ))}
        </div>
      );
    }

    const view = render(
      <QueryClientProvider client={queryClient}>
        <HistoryProbe userId={USER_A.id} />
      </QueryClientProvider>
    );

    await waitFor(() => expect(resolveDelayedA).toBeTypeOf("function"));

    // Session switches from A to B while A's paginated history fetch is still in flight
    activeUser = USER_B;
    bumpSessionEpoch(queryClient);
    await queryClient.cancelQueries({ queryKey: privateKeys.all });
    queryClient.removeQueries({ queryKey: privateKeys.all });
    queryClient.setQueryData(authKeys.session(), USER_B);

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <HistoryProbe userId={USER_B.id} />
      </QueryClientProvider>
    );

    expect(await screen.findByText("131")).toBeInTheDocument();

    // Delayed User A response arrives late and must not populate cache or UI
    resolveDelayedA(
      jsonResponse(
        {
          readings: [
            {
              id: "a-secret-1",
              userId: USER_A.id,
              date: "2026-12-28",
              slot: "Morning (fasting)",
              glucoseValue: 599,
              createdAt: "2026-12-28T01:00:00.000Z",
              updatedAt: "2026-12-28T01:00:00.000Z",
            },
          ],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        },
        200
      )
    );

    await waitFor(() => {
      expect(
        queryClient.getQueryData(
          privateKeys.readingsHistory(USER_A.id, { page: 1, limit: 10 })
        )
      ).toBeUndefined();
      expect(
        queryClient.getQueryData(
          privateKeys.readingsHistory(USER_A.id, { page: 2, limit: 10 })
        )
      ).toBeUndefined();
    });
    expect(screen.queryByText("599")).not.toBeInTheDocument();
  });

  it.each([
    "list-before-detail",
    "detail-before-list",
  ] as const)(
    "C1 regression (%s): recovers from page 2 to page 1 when editing the sole item out of an active slot filter",
    async (completionOrder) => {
      const todayIst = getTodayIST();
      let store: Reading[] = Array.from({ length: 11 }, (_, i) => ({
        id: `r-c1-${i}`,
        userId: SAMPLE_USER.id,
        date: shiftCalendarDate(todayIst, -i),
        slot: "Morning (fasting)" as ReadingSlot,
        glucoseValue: 95 + i,
        createdAt: "2026-12-28T01:00:00.000Z",
        updatedAt: "2026-12-28T01:00:00.000Z",
      }));

      let gatePostPatchRefetches = false;
      let listRefetchCount = 0;
      let detailRefetchCount = 0;
      let resolveListRefetch!: () => void;
      let resolveDetailRefetch!: () => void;
      const listGate = new Promise<void>((resolve) => {
        resolveListRefetch = resolve;
      });
      const detailGate = new Promise<void>((resolve) => {
        resolveDetailRefetch = resolve;
      });

      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          const method = (init?.method ?? "GET").toUpperCase();

          if (url === "/api/auth/me") {
            return jsonResponse({ user: SAMPLE_USER }, 200);
          }

          if (url.startsWith("/api/readings?") && method === "GET") {
            if (gatePostPatchRefetches) {
              listRefetchCount += 1;
              await listGate;
            }
            const parsed = new URL(url, "http://localhost");
            const page = Number(parsed.searchParams.get("page") ?? "1");
            const limit = Number(parsed.searchParams.get("limit") ?? "10");
            const slotParam = parsed.searchParams.get("slot");
            const filtered = store
              .filter((r) => (!slotParam ? true : r.slot === slotParam))
              .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
            const total = filtered.length;
            const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
            const offset = (page - 1) * limit;
            return jsonResponse(
              {
                readings: filtered.slice(offset, offset + limit),
                pagination: { page, limit, total, totalPages },
              },
              200
            );
          }

          if (url.startsWith("/api/readings/") && method === "PATCH") {
            const id = decodeURIComponent(url.replace("/api/readings/", ""));
            const body = JSON.parse(String(init?.body)) as Partial<Reading>;
            store = store.map((r) => (r.id === id ? { ...r, ...body } : r));
            gatePostPatchRefetches = true;
            return jsonResponse(
              { reading: store.find((r) => r.id === id) },
              200
            );
          }

          if (url.startsWith("/api/readings/") && method === "GET") {
            if (gatePostPatchRefetches) {
              detailRefetchCount += 1;
              await detailGate;
            }
            const id = decodeURIComponent(url.replace("/api/readings/", ""));
            return jsonResponse(
              { reading: store.find((r) => r.id === id) },
              200
            );
          }

          if (url.startsWith("/api/reports/")) {
            return jsonResponse(
              {
                report: {
                  type: "daily",
                  selectedDate: todayIst,
                  startDate: todayIst,
                  endDate: todayIst,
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
      const encodedSlot = encodeURIComponent("Morning (fasting)");
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[`/readings?page=2&slot=${encodedSlot}`]}>
            <AppRoutes />
          </MemoryRouter>
        </QueryClientProvider>
      );

      expect(
        await screen.findByText(/Showing 11–11 of 11 readings/)
      ).toBeInTheDocument();

      const user = userEvent.setup();
      const targetDate = shiftCalendarDate(todayIst, -10);
      await user.click(
        screen.getByRole("button", {
          name: `Edit Morning (fasting) reading on ${targetDate}`,
        })
      );

      const dialog = await screen.findByRole("dialog", { name: "Edit reading" });
      await user.selectOptions(
        within(dialog).getByLabelText("Reading slot"),
        "After lunch"
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Save changes" })
      );

      await waitFor(() => {
        expect(listRefetchCount).toBe(1);
        expect(detailRefetchCount).toBe(1);
      });

      gatePostPatchRefetches = false;
      if (completionOrder === "list-before-detail") {
        resolveListRefetch();
        await waitFor(() => {
          expect(
            screen.getByRole("heading", { name: "Page 2 has no readings" })
          ).toBeInTheDocument();
        });
        resolveDetailRefetch();
      } else {
        resolveDetailRefetch();
        await waitFor(() => {
          expect(
            queryClient.getQueryState(
              privateKeys.readingDetail(SAMPLE_USER.id, "r-c1-10")
            )?.isInvalidated
          ).toBe(false);
        });
        // Modal remains pending until list refetch settles too.
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        resolveListRefetch();
      }

      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      expect(
        await screen.findByText(/Showing 1–10 of 10 readings/)
      ).toBeInTheDocument();
      expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
      expect(screen.getByLabelText("Filter by slot")).toHaveValue(
        "Morning (fasting)"
      );
    }
  );

  it("C2 regression: stays on page 2 after deleting its sole visible row when a concurrent insert keeps page 2 populated", async () => {
    const todayIst = getTodayIST();
    let store: Reading[] = Array.from({ length: 11 }, (_, i) => ({
      id: `r-c2-${i}`,
      userId: SAMPLE_USER.id,
      date: shiftCalendarDate(todayIst, -i),
      slot: "Morning (fasting)" as ReadingSlot,
      glucoseValue: 100 + i,
      createdAt: "2026-12-28T01:00:00.000Z",
      updatedAt: "2026-12-28T01:00:00.000Z",
    }));

    let concurrentInsertDone = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = (init?.method ?? "GET").toUpperCase();

        if (url === "/api/auth/me") {
          return jsonResponse({ user: SAMPLE_USER }, 200);
        }

        if (url.startsWith("/api/readings?") && method === "GET") {
          const parsed = new URL(url, "http://localhost");
          const page = Number(parsed.searchParams.get("page") ?? "1");
          const limit = Number(parsed.searchParams.get("limit") ?? "10");
          const sorted = [...store].sort((a, b) =>
            a.date > b.date ? -1 : a.date < b.date ? 1 : 0
          );
          const total = sorted.length;
          const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
          const offset = (page - 1) * limit;
          return jsonResponse(
            {
              readings: sorted.slice(offset, offset + limit),
              pagination: { page, limit, total, totalPages },
            },
            200
          );
        }

        if (url.startsWith("/api/readings/") && method === "DELETE") {
          const id = decodeURIComponent(url.replace("/api/readings/", ""));
          store = store.filter((r) => r.id !== id);
          if (!concurrentInsertDone) {
            concurrentInsertDone = true;
            // Concurrent insert from another session keeps total at 11 (totalPages 2, 1 item on page 2).
            store.push({
              id: "r-c2-concurrent",
              userId: SAMPLE_USER.id,
              date: shiftCalendarDate(todayIst, -11),
              slot: "Morning (fasting)",
              glucoseValue: 177,
              createdAt: "2026-12-28T02:00:00.000Z",
              updatedAt: "2026-12-28T02:00:00.000Z",
            });
          }
          return new Response(null, { status: 204 });
        }

        if (url.startsWith("/api/reports/")) {
          return jsonResponse(
            {
              report: {
                type: "daily",
                selectedDate: todayIst,
                startDate: todayIst,
                endDate: todayIst,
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
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/readings?page=2"]}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      await screen.findByText(/Showing 11–11 of 11 readings/)
    ).toBeInTheDocument();

    const user = userEvent.setup();
    const targetDate = shiftCalendarDate(todayIst, -10);
    await user.click(
      screen.getByRole("button", {
        name: `Delete Morning (fasting) reading on ${targetDate}`,
      })
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Delete reading" })
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Must remain on page 2 showing the concurrent reading rather than jumping back to page 1.
    expect(
      await screen.findByText(/Showing 11–11 of 11 readings/)
    ).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getAllByText(/177/).length).toBeGreaterThanOrEqual(1);
  });

  it("recovers to filtered page 1 when deleting leaves zero matches and skips clamping when post-mutation refetch fails", async () => {
    const todayIst = getTodayIST();
    const initialReadings: Reading[] = Array.from({ length: 11 }, (_, i) => ({
      id: `r-empty-${i}`,
      userId: SAMPLE_USER.id,
      date: shiftCalendarDate(todayIst, -i),
      slot: "Morning (fasting)" as ReadingSlot,
      glucoseValue: 100 + i,
      createdAt: "2026-12-28T01:00:00.000Z",
      updatedAt: "2026-12-28T01:00:00.000Z",
    }));

    // Case A: post-delete refetch fails -> stays on page 2 showing error rather than clamping from stale data.
    let failRefetchAfterDelete = true;
    let storeA = [...initialReadings];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/auth/me") {
          return jsonResponse({ user: SAMPLE_USER }, 200);
        }
        if (url.startsWith("/api/readings?") && method === "GET") {
          if (failRefetchAfterDelete && storeA.length < 11) {
            return jsonResponse(
              { error: { code: "INTERNAL_ERROR", message: "Refetch failed." } },
              500
            );
          }
          const parsed = new URL(url, "http://localhost");
          const page = Number(parsed.searchParams.get("page") ?? "1");
          const limit = Number(parsed.searchParams.get("limit") ?? "10");
          const sorted = [...storeA].sort((a, b) =>
            a.date > b.date ? -1 : a.date < b.date ? 1 : 0
          );
          const total = sorted.length;
          const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
          const offset = (page - 1) * limit;
          return jsonResponse(
            {
              readings: sorted.slice(offset, offset + limit),
              pagination: { page, limit, total, totalPages },
            },
            200
          );
        }
        if (url.startsWith("/api/readings/") && method === "DELETE") {
          const id = decodeURIComponent(url.replace("/api/readings/", ""));
          storeA = storeA.filter((r) => r.id !== id);
          return new Response(null, { status: 204 });
        }
        if (url.startsWith("/api/reports/")) {
          return jsonResponse(
            {
              report: {
                type: "daily",
                selectedDate: todayIst,
                startDate: todayIst,
                endDate: todayIst,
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

    function LocationProbe() {
      const loc = useLocation();
      return <div data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</div>;
    }

    const user = userEvent.setup();
    const clientA = createAppQueryClient();
    const viewA = render(
      <QueryClientProvider client={clientA}>
        <MemoryRouter initialEntries={["/readings?page=2"]}>
          <LocationProbe />
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      await screen.findByText(/Showing 11–11 of 11 readings/)
    ).toBeInTheDocument();

    const lastDate = shiftCalendarDate(todayIst, -10);
    await user.click(
      screen.getByRole("button", {
        name: `Delete Morning (fasting) reading on ${lastDate}`,
      })
    );
    const deleteDialogA = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    await user.click(
      within(deleteDialogA).getByRole("button", { name: "Delete reading" })
    );

    expect(
      await screen.findByText("Unable to load readings")
    ).toBeInTheDocument();
    expect(screen.getByTestId("loc-probe")).toHaveTextContent(
      "/readings?page=2"
    );
    viewA.unmount();

    // Case B: deleting when server empties remaining matches recovers to page 1 preserving active slot filter.
    let storeB = [...initialReadings];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/auth/me") {
          return jsonResponse({ user: SAMPLE_USER }, 200);
        }
        if (url.startsWith("/api/readings?") && method === "GET") {
          const parsed = new URL(url, "http://localhost");
          const page = Number(parsed.searchParams.get("page") ?? "1");
          const limit = Number(parsed.searchParams.get("limit") ?? "10");
          const slotParam = parsed.searchParams.get("slot");
          const filtered = storeB
            .filter((r) => (!slotParam ? true : r.slot === slotParam))
            .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
          const total = filtered.length;
          const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
          const offset = (page - 1) * limit;
          return jsonResponse(
            {
              readings: filtered.slice(offset, offset + limit),
              pagination: { page, limit, total, totalPages },
            },
            200
          );
        }
        if (url.startsWith("/api/readings/") && method === "DELETE") {
          storeB = [];
          return new Response(null, { status: 204 });
        }
        if (url.startsWith("/api/reports/")) {
          return jsonResponse(
            {
              report: {
                type: "daily",
                selectedDate: todayIst,
                startDate: todayIst,
                endDate: todayIst,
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

    const clientB = createAppQueryClient();
    render(
      <QueryClientProvider client={clientB}>
        <MemoryRouter
          initialEntries={[
            `/readings?page=2&slot=${encodeURIComponent("Morning (fasting)")}`,
          ]}
        >
          <LocationProbe />
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      await screen.findByText(/Showing 11–11 of 11 readings/)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: `Delete Morning (fasting) reading on ${lastDate}`,
      })
    );
    const deleteDialogB = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    await user.click(
      within(deleteDialogB).getByRole("button", { name: "Delete reading" })
    );

    expect(
      await screen.findByText("No readings match the selected filters")
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Filter by slot")).toHaveValue(
      "Morning (fasting)"
    );
    expect(screen.getByTestId("loc-probe")).toHaveTextContent(
      "/readings?slot=Morning+%28fasting%29"
    );
  });

  it("does not allow a delayed mutation completion to override newer navigation, filters, or session transitions", async () => {
    const todayIst = getTodayIST();
    const USER_B: PublicUser = {
      ...SAMPLE_USER,
      id: "user-delayed-b",
      name: "Beta Delayed",
    };

    const initialReadings: Reading[] = Array.from({ length: 11 }, (_, i) => ({
      id: `r-stale-${i}`,
      userId: SAMPLE_USER.id,
      date: shiftCalendarDate(todayIst, -i),
      slot: "Morning (fasting)" as ReadingSlot,
      glucoseValue: 100 + i,
      createdAt: "2026-12-28T01:00:00.000Z",
      updatedAt: "2026-12-28T01:00:00.000Z",
    }));

    let store = [...initialReadings];
    let resolveDelayedDelete!: (res: Response) => void;
    let activeSessionUser: PublicUser = SAMPLE_USER;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = (init?.method ?? "GET").toUpperCase();

        if (url === "/api/auth/me") {
          return jsonResponse({ user: activeSessionUser }, 200);
        }

        if (url.startsWith("/api/readings?") && method === "GET") {
          const parsed = new URL(url, "http://localhost");
          const page = Number(parsed.searchParams.get("page") ?? "1");
          const limit = Number(parsed.searchParams.get("limit") ?? "10");
          const slotParam = parsed.searchParams.get("slot");
          const filtered = store
            .filter((r) =>
              activeSessionUser.id === USER_B.id
                ? false
                : !slotParam
                  ? true
                  : r.slot === slotParam
            )
            .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
          const total = filtered.length;
          const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
          const offset = (page - 1) * limit;
          return jsonResponse(
            {
              readings: sortedOrEmpty(filtered, offset, limit),
              pagination: { page, limit, total, totalPages },
            },
            200
          );
        }

        if (url.startsWith("/api/readings/") && method === "DELETE") {
          const id = decodeURIComponent(url.replace("/api/readings/", ""));
          store = store.filter((r) => r.id !== id);
          return new Promise<Response>((resolve) => {
            resolveDelayedDelete = resolve;
          });
        }

        if (url.startsWith("/api/reports/")) {
          return jsonResponse(
            {
              report: {
                type: "daily",
                selectedDate: todayIst,
                startDate: todayIst,
                endDate: todayIst,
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

    function sortedOrEmpty(items: Reading[], offset: number, limit: number) {
      return items.slice(offset, offset + limit);
    }

    function LocationProbe() {
      const loc = useLocation();
      return <div data-testid="stale-loc">{`${loc.pathname}${loc.search}`}</div>;
    }

    const user = userEvent.setup();
    const queryClient = createAppQueryClient();
    const encodedSlot = encodeURIComponent("Morning (fasting)");

    // Case 1: Navigate to unfiltered /readings (page 1) while DELETE from /readings?page=2&slot=... is in flight.
    const view1 = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/readings?page=2&slot=${encodedSlot}`]}>
          <LocationProbe />
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      await screen.findByText(/Showing 11–11 of 11 readings/)
    ).toBeInTheDocument();

    const targetDate = shiftCalendarDate(todayIst, -10);
    await user.click(
      screen.getByRole("button", {
        name: `Delete Morning (fasting) reading on ${targetDate}`,
      })
    );
    const deleteDialog1 = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    await user.click(
      within(deleteDialog1).getByRole("button", { name: "Delete reading" })
    );

    await waitFor(() => expect(resolveDelayedDelete).toBeTypeOf("function"));

    // Simulate user navigating to unfiltered /readings while mutation is pending.
    await user.click(screen.getByRole("link", { name: "Readings" }));
    await waitFor(() => {
      expect(screen.getByTestId("stale-loc")).toHaveTextContent(/^\/readings$/);
    });

    // Resolve delayed DELETE -> must NOT overwrite the newer /readings navigation with old slot filter.
    resolveDelayedDelete(new Response(null, { status: 204 }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.getByTestId("stale-loc")).toHaveTextContent(/^\/readings$/);
    expect(screen.getByLabelText("Filter by slot")).toHaveValue("ALL");
    view1.unmount();

    // Case 2: Switch session epoch / user while DELETE is in flight.
    store = [...initialReadings];
    let resolveDelayedDelete2!: (res: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = (init?.method ?? "GET").toUpperCase();
        if (url === "/api/auth/me") {
          return jsonResponse({ user: activeSessionUser }, 200);
        }
        if (url.startsWith("/api/readings?") && method === "GET") {
          if (activeSessionUser.id === USER_B.id) {
            return jsonResponse(
              {
                readings: [],
                pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
              },
              200
            );
          }
          const parsed = new URL(url, "http://localhost");
          const page = Number(parsed.searchParams.get("page") ?? "1");
          const limit = Number(parsed.searchParams.get("limit") ?? "10");
          const total = store.length;
          const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
          const offset = (page - 1) * limit;
          return jsonResponse(
            {
              readings: store.slice(offset, offset + limit),
              pagination: { page, limit, total, totalPages },
            },
            200
          );
        }
        if (url.startsWith("/api/readings/") && method === "DELETE") {
          return new Promise<Response>((resolve) => {
            resolveDelayedDelete2 = resolve;
          });
        }
        return jsonResponse({}, 404);
      })
    );

    const client2 = createAppQueryClient();
    render(
      <QueryClientProvider client={client2}>
        <MemoryRouter initialEntries={["/readings?page=2"]}>
          <LocationProbe />
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(
      await screen.findByText(/Showing 11–11 of 11 readings/)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: `Delete Morning (fasting) reading on ${targetDate}`,
      })
    );
    const deleteDialog2 = await screen.findByRole("dialog", {
      name: "Delete reading",
    });
    await user.click(
      within(deleteDialog2).getByRole("button", { name: "Delete reading" })
    );

    await waitFor(() => expect(resolveDelayedDelete2).toBeTypeOf("function"));

    // Session transitions to User B while User A's DELETE is pending.
    activeSessionUser = USER_B;
    bumpSessionEpoch(client2);
    await client2.cancelQueries({ queryKey: privateKeys.all });
    client2.removeQueries({ queryKey: privateKeys.all });
    client2.setQueryData(authKeys.session(), USER_B);

    resolveDelayedDelete2(new Response(null, { status: 204 }));

    expect(
      await screen.findByRole("heading", { name: "Page 2 has no readings" })
    ).toBeInTheDocument();
    // Must not execute User A's post-delete navigation to page 1 under User B's session.
    expect(screen.getByTestId("stale-loc")).toHaveTextContent(
      "/readings?page=2"
    );
  });
});
