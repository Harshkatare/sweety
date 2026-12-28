import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../../App";
import { createAppQueryClient, privateKeys } from "../../lib/query/client";
import type { PublicUser } from "../auth/auth.types";
import { sortReadingsChronologically } from "../readings/readings.chart";
import type { Reading } from "../readings/readings.types";
import type { DailyReport, PeriodSummaryReport } from "./reports.types";
import { getExpectedReportBounds } from "./reports.utils";

const SAMPLE_USER: PublicUser = {
  id: "user-reports-1",
  name: "Harsh Katare",
  email: "harsh.synthetic@example.com",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

function makeReading(
  id: string,
  date: string,
  slot: Reading["slot"],
  glucoseValue: number
): Reading {
  return {
    id,
    userId: SAMPLE_USER.id,
    date,
    slot,
    glucoseValue,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  };
}

// PRD Section 10.3 synthetic fixture
const FIXTURE_READINGS: Reading[] = [
  makeReading("r-sep-1", "2026-09-01", "Morning (fasting)", 100),
  makeReading("r-sep-30", "2026-09-30", "After lunch", 200),
  makeReading("r-oct-1", "2026-10-01", "Morning (fasting)", 80),
  makeReading("r-oct-15-1", "2026-10-15", "Morning (fasting)", 95),
  makeReading("r-oct-15-2", "2026-10-15", "After breakfast", 128),
  makeReading("r-oct-15-3", "2026-10-15", "After lunch", 142),
  makeReading("r-oct-15-4", "2026-10-15", "After dinner", 116),
  makeReading("r-oct-16", "2026-10-16", "Morning (fasting)", 300),
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function summarize(
  items: readonly Reading[]
): { highest: number | null; lowest: number | null; average: number | null; count: number } {
  if (items.length === 0) {
    return { highest: null, lowest: null, average: null, count: 0 };
  }
  const values = items.map((r) => r.glucoseValue);
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    highest: Math.max(...values),
    lowest: Math.min(...values),
    average: Number((sum / values.length).toFixed(1)),
    count: items.length,
  };
}

function renderReportsApp(
  initialPath: string,
  initialReadings: Reading[] = FIXTURE_READINGS,
  options: { readonly failReports?: boolean } = {}
) {
  let store = [...initialReadings];
  let failNextReport = options.failReports ?? false;
  const queryClient = createAppQueryClient();

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method ?? "GET").toUpperCase();

    if (url === "/api/auth/me") {
      return jsonResponse({ user: SAMPLE_USER }, 200);
    }

    if (url === "/api/readings" && method === "GET") {
      return jsonResponse({ readings: store }, 200);
    }

    if (url.startsWith("/api/readings/") && method === "GET") {
      const id = decodeURIComponent(url.replace("/api/readings/", ""));
      const found = store.find((r) => r.id === id);
      return found ? jsonResponse({ reading: found }, 200) : jsonResponse({}, 404);
    }

    if (url.startsWith("/api/readings/") && method === "PATCH") {
      const id = decodeURIComponent(url.replace("/api/readings/", ""));
      const body = JSON.parse(String(init?.body)) as Partial<
        Pick<Reading, "date" | "slot" | "glucoseValue">
      >;
      store = store.map((r) => (r.id === id ? { ...r, ...body } : r));
      const updated = store.find((r) => r.id === id);
      return jsonResponse({ reading: updated }, 200);
    }

    if (url.startsWith("/api/reports/")) {
      if (failNextReport) {
        failNextReport = false;
        return jsonResponse(
          { error: { code: "INTERNAL_ERROR", message: "Report query failed." } },
          500
        );
      }
      const parsed = new URL(url, "http://localhost");
      const date = parsed.searchParams.get("date") ?? "2026-10-15";

      if (url.startsWith("/api/reports/daily")) {
        const dayItems = sortReadingsChronologically(
          store.filter((r) => r.date === date)
        );
        const report: DailyReport = {
          type: "daily",
          selectedDate: date,
          startDate: date,
          endDate: date,
          unit: "mg/dL",
          ...summarize(dayItems),
          readings: dayItems,
        };
        return jsonResponse({ report }, 200);
      }

      if (url.startsWith("/api/reports/month-to-date")) {
        const { startDate, endDate } = getExpectedReportBounds(
          "month-to-date",
          date
        );
        const items = store.filter(
          (r) => r.date >= startDate && r.date <= endDate
        );
        const report: PeriodSummaryReport = {
          type: "month-to-date",
          selectedDate: date,
          startDate,
          endDate,
          unit: "mg/dL",
          ...summarize(items),
        };
        return jsonResponse({ report }, 200);
      }

      if (url.startsWith("/api/reports/previous-month")) {
        const { startDate, endDate } = getExpectedReportBounds(
          "previous-month",
          date
        );
        const items = store.filter(
          (r) => r.date >= startDate && r.date <= endDate
        );
        const report: PeriodSummaryReport = {
          type: "previous-month",
          selectedDate: date,
          startDate,
          endDate,
          unit: "mg/dL",
          ...summarize(items),
        };
        return jsonResponse({ report }, 200);
      }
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

  return { ...rendered, fetchMock, queryClient };
}

describe("M4.3 Reports and Integration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders daily, month-to-date, and previous-month reports matching PRD fixture statistics and preserves selected date", async () => {
    renderReportsApp("/reports?type=daily&date=2026-10-15");
    const user = userEvent.setup();

    // Daily: 120.3 avg, 142 high, 95 low, 4 count, slot list
    expect(await screen.findByText("120.3")).toBeInTheDocument();
    expect(screen.getByText("142")).toBeInTheDocument();
    expect(screen.getByText("95")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("Morning (fasting)")).toBeInTheDocument();
    expect(screen.getByText("After dinner")).toBeInTheDocument();

    // Switch to Month-to-date -> Oct 1–15: 112.2 avg, 142 high, 80 low, 5 count
    await user.click(screen.getByRole("tab", { name: /Month-to-date/i }));
    expect(await screen.findByText("112.2")).toBeInTheDocument();
    expect(screen.getByText("80")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(
      screen.getAllByText("Oct 1, 2026 – Oct 15, 2026").length
    ).toBeGreaterThanOrEqual(1);

    // Switch to Previous month -> Sep 1–30: 150.0 avg, 200 high, 100 low, 2 count
    await user.click(screen.getByRole("tab", { name: /Previous month/i }));
    expect(await screen.findByText("150.0")).toBeInTheDocument();
    expect(screen.getByText("200")).toBeInTheDocument();
    expect(screen.getByText("100")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    expect(screen.getByText("Sep 1, 2026 – Sep 30, 2026")).toBeInTheDocument();
  });

  it("navigates from Overview quick-report cards while preserving selected historical date", async () => {
    renderReportsApp("/?date=2026-10-15");
    const user = userEvent.setup();

    expect(await screen.findByText("120.3")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: /Month-to-date/i }));

    expect(
      await screen.findByRole("heading", { name: "Month-to-date report" })
    ).toBeInTheDocument();
    expect(await screen.findByText("112.2")).toBeInTheDocument();
    expect(screen.getByLabelText("Selected date (IST)")).toHaveValue(
      "2026-10-15"
    );
  });

  it("shows empty period state and handles report error with working Retry", async () => {
    renderReportsApp("/reports?type=daily&date=2026-08-10", FIXTURE_READINGS, {
      failReports: true,
    });
    const user = userEvent.setup();

    expect(
      await screen.findByText("Unable to load report")
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByText("No readings recorded for this period")
    ).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(3);

    // Changing selected date to future date is ignored
    const dateInput = screen.getByLabelText("Selected date (IST)");
    fireEvent.change(dateInput, { target: { value: "2099-01-01" } });
    expect(dateInput).toHaveValue("2026-08-10");
  });

  it("invalidates all affected report types when editing or moving a reading across reporting boundaries", async () => {
    const { queryClient } = renderReportsApp("/reports?type=daily&date=2026-10-15");
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const user = userEvent.setup();

    expect(await screen.findByText("120.3")).toBeInTheDocument();

    // Edit After dinner reading on Oct 15 and move it into September (previous month!)
    await user.click(
      screen.getByRole("button", { name: "Edit After dinner reading" })
    );
    const dialog = await screen.findByRole("dialog", { name: "Edit reading" });
    const dateField = within(dialog).getByLabelText("Date");
    fireEvent.change(dateField, { target: { value: "2026-09-15" } });
    await user.click(
      within(dialog).getByRole("button", { name: "Save changes" })
    );

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: privateKeys.reports(SAMPLE_USER.id),
    });

    // Daily count on Oct 15 drops from 4 to 3; Previous month count rises from 2 to 3
    expect(await screen.findByText("3")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Previous month/i }));
    expect(await screen.findByText("3")).toBeInTheDocument();
    expect(screen.getByText("138.7")).toBeInTheDocument();
  });

  it("fetches the unpaginated readings list for multi-day report trend charts even when more than 10 readings exist", async () => {
    const fourteenReadings: Reading[] = Array.from({ length: 14 }, (_, i) =>
      makeReading(
        `r-oct-${i + 1}`,
        `2026-10-${String(i + 1).padStart(2, "0")}`,
        "Morning (fasting)",
        100 + i
      )
    );

    const { fetchMock } = renderReportsApp(
      "/reports?type=month-to-date&date=2026-10-15",
      fourteenReadings
    );

    expect(await screen.findByText("14")).toBeInTheDocument();
    expect(await screen.findByText("106.5")).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => url === "/api/readings")
    ).toBe(true);
    expect(
      fetchMock.mock.calls.some(
        ([url]) => typeof url === "string" && url.startsWith("/api/readings?")
      )
    ).toBe(false);
  });
});
