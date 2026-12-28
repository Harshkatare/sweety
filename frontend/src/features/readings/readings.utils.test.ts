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
