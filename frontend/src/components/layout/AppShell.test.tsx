import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../App";
import type { PublicUser } from "../../features/auth/auth.types";
import { createAppQueryClient } from "../../lib/query/client";

const SAMPLE_USER: PublicUser = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Harsh Katare",
  email: "harsh.synthetic@example.com",
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
};

function renderAuthenticatedApp(initialPath = "/") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/auth/me") {
        return new Response(JSON.stringify({ user: SAMPLE_USER }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === "/api/readings") {
        return new Response(JSON.stringify({ readings: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.startsWith("/api/readings?")) {
        return new Response(
          JSON.stringify({
            readings: [],
            pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          }
        );
      }
      if (url.startsWith("/api/reports/")) {
        const parsed = new URL(url, "http://localhost");
        const date = parsed.searchParams.get("date") ?? "2026-12-29";
        const type = url.includes("/month-to-date")
          ? "month-to-date"
          : url.includes("/previous-month")
            ? "previous-month"
            : "daily";
        return new Response(
          JSON.stringify({
            report: {
              type,
              selectedDate: date,
              startDate: date,
              endDate: date,
              unit: "mg/dL",
              highest: null,
              lowest: null,
              average: null,
              count: 0,
              ...(type === "daily" ? { readings: [] } : {}),
            },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    })
  );

  const queryClient = createAppQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("Authenticated application shell and navigation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders Sweety branding, real empty overview stats without fabricated numbers, and navigates across routes", async () => {
    const user = userEvent.setup();
    renderAuthenticatedApp("/");

    expect(
      await screen.findByRole("heading", { name: /Harsh/ })
    ).toBeInTheDocument();

    expect(screen.getAllByText("sweety.").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Your personal glucose companion.")).toBeInTheDocument();
    expect(await screen.findByText("0 / 4")).toBeInTheDocument();
    expect(screen.getByText("Health note")).toBeInTheDocument();

    // Ensure no fabricated reference stats appear
    expect(screen.queryByText("120.3")).not.toBeInTheDocument();
    expect(screen.queryByText("4 / 4")).not.toBeInTheDocument();

    // Navigate to Readings
    await user.click(screen.getByRole("link", { name: "Readings" }));
    expect(
      await screen.findByRole("heading", { name: "No readings recorded yet" })
    ).toBeInTheDocument();

    // Navigate to Reports
    await user.click(screen.getByRole("link", { name: "Reports" }));
    expect(
      await screen.findByRole("heading", { name: "Daily report" })
    ).toBeInTheDocument();
  });

  it("opens and closes mobile navigation drawer", async () => {
    const user = userEvent.setup();
    renderAuthenticatedApp("/");

    expect(
      await screen.findByRole("heading", { name: /Harsh/ })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Open navigation menu" })
    );
    expect(
      screen.getByRole("complementary", { name: "Mobile navigation" })
    ).toBeInTheDocument();

    await user.click(
      screen.getAllByRole("button", { name: "Close navigation menu" })[0]!
    );
    expect(
      screen.queryByRole("complementary", { name: "Mobile navigation" })
    ).not.toBeInTheDocument();
  });
});
