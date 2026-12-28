import {
  formatCalendarDate,
  getMonthStartDate,
  shiftCalendarDate,
} from "../../lib/date/ist";
import { READING_SLOTS, type Reading, type ReadingSlot } from "./readings.types";

export type ChartPeriod = "today" | "7d" | "month";

export const SLOT_SHORT_LABELS: Record<ReadingSlot, string> = {
  "Morning (fasting)": "Morning",
  "After breakfast": "After Breakfast",
  "After lunch": "After Lunch",
  "After dinner": "After Dinner",
};

const SLOT_ORDER = new Map<ReadingSlot, number>(
  READING_SLOTS.map((slot, index) => [slot, index])
);

export function getSlotSortIndex(slot: ReadingSlot): number {
  return SLOT_ORDER.get(slot) ?? 99;
}

export function sortReadingsChronologically(
  readings: readonly Reading[]
): Reading[] {
  return [...readings].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    return getSlotSortIndex(a.slot) - getSlotSortIndex(b.slot);
  });
}

export interface ChartPoint {
  readonly id: string;
  readonly label: string;
  readonly date: string;
  readonly slot: ReadingSlot;
  readonly glucoseValue: number;
}

export interface ChartPeriodRange {
  readonly startDate: string;
  readonly endDate: string;
}

export function getChartPeriodRange(
  selectedDate: string,
  period: ChartPeriod
): ChartPeriodRange {
  if (period === "today") {
    return { startDate: selectedDate, endDate: selectedDate };
  }
  if (period === "7d") {
    return {
      startDate: shiftCalendarDate(selectedDate, -6),
      endDate: selectedDate,
    };
  }
  return {
    startDate: getMonthStartDate(selectedDate),
    endDate: selectedDate,
  };
}

/**
 * Projects actual recorded measurements in chronological order for the selected chart window.
 * Never fabricates missing points or fills gaps with zeros.
 */
export function buildChartSeries(
  readings: readonly Reading[],
  selectedDate: string,
  period: ChartPeriod
): ChartPoint[] {
  const { startDate, endDate } = getChartPeriodRange(selectedDate, period);
  const filtered = readings.filter(
    (reading) => reading.date >= startDate && reading.date <= endDate
  );

  return sortReadingsChronologically(filtered).map((reading) => ({
    id: reading.id,
    label:
      period === "today"
        ? SLOT_SHORT_LABELS[reading.slot]
        : `${formatCalendarDate(reading.date, "short")} · ${SLOT_SHORT_LABELS[reading.slot]}`,
    date: reading.date,
    slot: reading.slot,
    glucoseValue: reading.glucoseValue,
  }));
}

export function formatAverageMgDl(average: number | null): string {
  if (average === null) {
    return "—";
  }
  return average.toFixed(1);
}

/**
 * Computes average difference against the previous calendar day only when both days have readings.
 */
export function computePreviousDayDelta(
  currentAverage: number | null,
  previousAverage: number | null
): number | null {
  if (currentAverage === null || previousAverage === null) {
    return null;
  }
  return Number((currentAverage - previousAverage).toFixed(1));
}
