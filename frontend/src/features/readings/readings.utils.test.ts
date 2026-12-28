import { describe, expect, it } from "vitest";
import {
  getMonthStartDate,
  getTodayIST,
  isValidCalendarDate,
  shiftCalendarDate,
} from "../../lib/date/ist";
import {
  buildChartSeries,
  computePreviousDayDelta,
  formatAverageMgDl,
  getChartPeriodRange,
} from "./readings.chart";
import {
  buildPaginationItems,
  buildReadingsHistorySearchParams,
  getVisibleReadingRange,
  parseReadingsHistorySearchParams,
  resolvePostMutationPage,
} from "./readings.history";
import type { Reading } from "./readings.types";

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
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
  };
}

describe("IST date and chart-period calculations", () => {
  it("resolves today in Asia/Kolkata across UTC midnight boundary", () => {
    // 2026-12-28 18:35 UTC is 2026-12-29 00:05 IST
    const instant = new Date("2026-12-28T18:35:00.000Z");
    expect(getTodayIST(instant)).toBe("2026-12-29");
  });

  it("validates calendar dates including leap years and shifts dates cleanly", () => {
    expect(isValidCalendarDate("2024-02-29")).toBe(true);
    expect(isValidCalendarDate("2025-02-29")).toBe(false);
    expect(isValidCalendarDate("2026-04-31")).toBe(false);
    expect(isValidCalendarDate("2026-1-5")).toBe(false);

    expect(shiftCalendarDate("2026-01-01", -1)).toBe("2025-12-31");
    expect(shiftCalendarDate("2024-03-01", -1)).toBe("2024-02-29");
    expect(getMonthStartDate("2026-12-28")).toBe("2026-12-01");
  });

  it("computes inclusive chart period ranges", () => {
    expect(getChartPeriodRange("2026-12-28", "today")).toEqual({
      startDate: "2026-12-28",
      endDate: "2026-12-28",
    });
    expect(getChartPeriodRange("2026-12-28", "7d")).toEqual({
      startDate: "2026-12-22",
      endDate: "2026-12-28",
    });
    expect(getChartPeriodRange("2026-12-28", "month")).toEqual({
      startDate: "2026-12-01",
      endDate: "2026-12-28",
    });
  });

  it("builds chronological chart series from actual recorded points without fabricating gaps", () => {
    const readings: Reading[] = [
      makeReading("4", "2026-12-28", "After dinner", 116),
      makeReading("1", "2026-12-28", "Morning (fasting)", 95),
      makeReading("2", "2026-12-22", "After lunch", 134),
      makeReading("out", "2026-12-21", "Morning (fasting)", 90),
      makeReading("future-rel", "2026-12-29", "Morning (fasting)", 150),
    ];

    const daySeries = buildChartSeries(readings, "2026-12-28", "today");
    expect(daySeries.map((p) => [p.slot, p.glucoseValue])).toEqual([
      ["Morning (fasting)", 95],
      ["After dinner", 116],
    ]);

    const sevenDaySeries = buildChartSeries(readings, "2026-12-28", "7d");
    expect(sevenDaySeries.map((p) => p.id)).toEqual(["2", "1", "4"]);

    const monthSeries = buildChartSeries(readings, "2026-12-28", "month");
    expect(monthSeries.map((p) => p.id)).toEqual(["out", "2", "1", "4"]);
  });

  it("formats averages to one decimal place and omits comparison when either day is empty", () => {
    expect(formatAverageMgDl(null)).toBe("—");
    expect(formatAverageMgDl(120)).toBe("120.0");
    expect(formatAverageMgDl(120.3)).toBe("120.3");

    expect(computePreviousDayDelta(120.3, 127.1)).toBe(-6.8);
    expect(computePreviousDayDelta(120.3, null)).toBeNull();
    expect(computePreviousDayDelta(null, 127.1)).toBeNull();
  });
});

describe("reading history pagination utilities", () => {
  it("parses and sanitizes search parameters with safe defaults", () => {
    expect(
      parseReadingsHistorySearchParams(
        new URLSearchParams("page=3&date=2026-10-15&slot=After+lunch")
      )
    ).toEqual({
      page: 3,
      date: "2026-10-15",
      slot: "After lunch",
    });

    expect(
      parseReadingsHistorySearchParams(
        new URLSearchParams("page=0&date=2026-02-29&slot=Before+bed")
      )
    ).toEqual({
      page: 1,
      date: "",
      slot: "ALL",
    });

    expect(
      parseReadingsHistorySearchParams(
        new URLSearchParams("page=999999999999999&date=bad")
      )
    ).toEqual({
      page: 1,
      date: "",
      slot: "ALL",
    });
  });

  it("serializes history search parameters omitting defaults", () => {
    expect(
      buildReadingsHistorySearchParams({ page: 1, date: "", slot: "ALL" }).toString()
    ).toBe("");
    expect(
      buildReadingsHistorySearchParams({
        page: 2,
        date: "2026-10-15",
        slot: "After dinner",
      }).toString()
    ).toBe("page=2&date=2026-10-15&slot=After+dinner");
  });

  it("computes visible ranges and post-mutation target pages accurately", () => {
    expect(getVisibleReadingRange(1, 10, 10, 23)).toEqual({
      start: 1,
      end: 10,
    });
    expect(getVisibleReadingRange(3, 10, 3, 23)).toEqual({
      start: 21,
      end: 23,
    });
    expect(getVisibleReadingRange(4, 10, 0, 23)).toEqual({
      start: 0,
      end: 0,
    });

    // Server metadata confirms page became invalid (total 20, totalPages 2) -> recover to page 2.
    expect(
      resolvePostMutationPage(3, { page: 3, limit: 10, total: 20, totalPages: 2 })
    ).toBe(2);
    // Server metadata confirms page 2 remains valid (e.g. concurrent insert kept total 11) -> stay on page 2.
    expect(
      resolvePostMutationPage(2, { page: 2, limit: 10, total: 11, totalPages: 2 })
    ).toBe(2);
    // Server metadata confirms zero matching records remain -> recover to page 1.
    expect(
      resolvePostMutationPage(2, { page: 2, limit: 10, total: 0, totalPages: 0 })
    ).toBe(1);
    // Valid page 1 stays on page 1.
    expect(
      resolvePostMutationPage(1, { page: 1, limit: 10, total: 5, totalPages: 1 })
    ).toBe(1);
  });

  it("builds compact page number lists with ellipsis for large and out-of-range page counts", () => {
    expect(buildPaginationItems(1, 0)).toEqual([]);
    expect(buildPaginationItems(2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPaginationItems(1, 10)).toEqual([
      1,
      2,
      3,
      4,
      "ellipsis",
      10,
    ]);
    expect(buildPaginationItems(5, 10)).toEqual([
      1,
      "ellipsis",
      4,
      5,
      6,
      "ellipsis",
      10,
    ]);
    expect(buildPaginationItems(10, 10)).toEqual([
      1,
      "ellipsis",
      7,
      8,
      9,
      10,
    ]);
    expect(buildPaginationItems(15, 10)).toEqual([
      1,
      "ellipsis",
      7,
      8,
      9,
      10,
    ]);
  });
});
