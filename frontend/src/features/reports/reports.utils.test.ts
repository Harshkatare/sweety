import { describe, expect, it } from "vitest";
import type { Reading } from "../readings/readings.types";
import {
  buildReportChartPoints,
  formatMonthYearLabel,
  formatReportRange,
  getExpectedReportBounds,
  parseReportSearchParams,
} from "./reports.utils";

function makeReading(
  id: string,
  date: string,
  slot: Reading["slot"],
  glucoseValue: number
): Reading {
  return {
    id,
    userId: "user-1",
    date,
    slot,
    glucoseValue,
    createdAt: "2026-10-15T00:00:00.000Z",
    updatedAt: "2026-10-15T00:00:00.000Z",
  };
}

describe("Reports URL parsing and date-range semantics", () => {
  it("parses valid URL params and falls back safely on invalid or future params", () => {
    const today = "2026-12-29";

    expect(
      parseReportSearchParams(
        new URLSearchParams("type=month-to-date&date=2026-10-15"),
        today
      )
    ).toEqual({ type: "month-to-date", date: "2026-10-15" });

    expect(
      parseReportSearchParams(
        new URLSearchParams("type=unknown&date=2026-99-99"),
        today
      )
    ).toEqual({ type: "daily", date: today });

    expect(
      parseReportSearchParams(
        new URLSearchParams("type=previous-month&date=2027-01-05"),
        today
      )
    ).toEqual({ type: "previous-month", date: today });
  });

  it("computes exact daily, month-to-date, and previous-month bounds including rollovers and leap years", () => {
    expect(getExpectedReportBounds("daily", "2026-10-15")).toEqual({
      startDate: "2026-10-15",
      endDate: "2026-10-15",
    });
    expect(getExpectedReportBounds("month-to-date", "2026-10-15")).toEqual({
      startDate: "2026-10-01",
      endDate: "2026-10-15",
    });
    expect(getExpectedReportBounds("previous-month", "2026-10-15")).toEqual({
      startDate: "2026-09-01",
      endDate: "2026-09-30",
    });

    // January -> December previous year rollover
    expect(getExpectedReportBounds("previous-month", "2026-01-10")).toEqual({
      startDate: "2025-12-01",
      endDate: "2025-12-31",
    });

    // Leap-year February vs non-leap-year February
    expect(getExpectedReportBounds("previous-month", "2024-03-05")).toEqual({
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });
    expect(getExpectedReportBounds("previous-month", "2025-03-05")).toEqual({
      startDate: "2025-02-01",
      endDate: "2025-02-28",
    });

    expect(formatMonthYearLabel("2026-09-01")).toBe("September 2026");
    expect(formatReportRange("2026-10-01", "2026-10-15")).toBe(
      "Oct 1, 2026 – Oct 15, 2026"
    );
  });

  it("filters and chronologically orders actual measurements for report charts", () => {
    const readings: Reading[] = [
      makeReading("oct16", "2026-10-16", "Morning (fasting)", 300),
      makeReading("oct15-d", "2026-10-15", "After dinner", 116),
      makeReading("oct15-m", "2026-10-15", "Morning (fasting)", 95),
      makeReading("oct1", "2026-10-01", "Morning (fasting)", 80),
      makeReading("sep30", "2026-09-30", "After lunch", 200),
    ];

    const mtdPoints = buildReportChartPoints(
      readings,
      "2026-10-01",
      "2026-10-15",
      "month-to-date"
    );
    expect(mtdPoints.map((p) => p.id)).toEqual(["oct1", "oct15-m", "oct15-d"]);
  });
});
