import {
  formatCalendarDate,
  getMonthStartDate,
  isValidCalendarDate,
} from "../../lib/date/ist";
import {
  SLOT_SHORT_LABELS,
  sortReadingsChronologically,
  type ChartPoint,
} from "../readings/readings.chart";
import type { Reading } from "../readings/readings.types";
import { REPORT_TYPES, type ReportType } from "./reports.types";

export interface ReportSelection {
  readonly type: ReportType;
  readonly date: string;
}

export function parseReportSearchParams(
  searchParams: URLSearchParams,
  todayIst: string
): ReportSelection {
  const rawType = searchParams.get("type");
  const type: ReportType =
    rawType && (REPORT_TYPES as readonly string[]).includes(rawType)
      ? (rawType as ReportType)
      : "daily";

  const rawDate = searchParams.get("date");
  const date =
    rawDate && isValidCalendarDate(rawDate) && rawDate <= todayIst
      ? rawDate
      : todayIst;

  return { type, date };
}

export function getPreviousMonthBounds(selectedDate: string): {
  readonly startDate: string;
  readonly endDate: string;
} {
  if (!isValidCalendarDate(selectedDate)) {
    throw new Error(`Invalid calendar date: ${selectedDate}`);
  }
  const year = Number(selectedDate.slice(0, 4));
  const month = Number(selectedDate.slice(5, 7));
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
  const ym = `${String(prevYear).padStart(4, "0")}-${String(prevMonth).padStart(2, "0")}`;

  return {
    startDate: `${ym}-01`,
    endDate: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function getExpectedReportBounds(
  type: ReportType,
  selectedDate: string
): { readonly startDate: string; readonly endDate: string } {
  if (type === "daily") {
    return { startDate: selectedDate, endDate: selectedDate };
  }
  if (type === "month-to-date") {
    return {
      startDate: getMonthStartDate(selectedDate),
      endDate: selectedDate,
    };
  }
  return getPreviousMonthBounds(selectedDate);
}

export function formatReportRange(startDate: string, endDate: string): string {
  if (startDate === endDate) {
    return formatCalendarDate(startDate, "medium");
  }
  return `${formatCalendarDate(startDate, "medium")} – ${formatCalendarDate(endDate, "medium")}`;
}

export function formatMonthYearLabel(date: string): string {
  if (!isValidCalendarDate(date)) {
    return date;
  }
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const utcDate = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(utcDate);
}

export function buildReportChartPoints(
  readings: readonly Reading[],
  startDate: string,
  endDate: string,
  type: ReportType
): ChartPoint[] {
  const inRange = readings.filter(
    (reading) => reading.date >= startDate && reading.date <= endDate
  );

  return sortReadingsChronologically(inRange).map((reading) => ({
    id: reading.id,
    label:
      type === "daily"
        ? SLOT_SHORT_LABELS[reading.slot]
        : `${formatCalendarDate(reading.date, "short")} · ${SLOT_SHORT_LABELS[reading.slot]}`,
    date: reading.date,
    slot: reading.slot,
    glucoseValue: reading.glucoseValue,
  }));
}
