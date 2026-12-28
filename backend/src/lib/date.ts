import { z } from "zod";

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export interface CalendarDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export interface DateRange {
  readonly startDate: string;
  readonly endDate: string;
}

/**
 * Returns the current calendar date (YYYY-MM-DD) in Asia/Kolkata (IST).
 */
export function getTodayIST(now: Date = new Date()): string {
  const parts = istDateFormatter.formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;

  if (!year || !month || !day) {
    throw new Error("Failed to format calendar date in Asia/Kolkata.");
  }

  return `${year}-${month}-${day}`;
}

/**
 * Returns true only for real calendar dates in strict YYYY-MM-DD form, including leap-year rules.
 */
export function isValidCalendarDate(value: string): boolean {
  const match = CALENDAR_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

/**
 * Parses a validated YYYY-MM-DD string into numeric calendar components without timezone conversion.
 */
export function parseCalendarDateParts(value: string): CalendarDateParts {
  if (!isValidCalendarDate(value)) {
    throw new Error(`Invalid calendar date: ${value}`);
  }

  return {
    year: Number(value.slice(0, 4)),
    month: Number(value.slice(5, 7)),
    day: Number(value.slice(8, 10)),
  };
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function formatYearMonth(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

/**
 * Returns the inclusive month-to-date range [first day of selected month, selectedDate].
 */
export function getMonthToDateRange(selectedDate: string): DateRange {
  const { year, month } = parseCalendarDateParts(selectedDate);
  return {
    startDate: `${formatYearMonth(year, month)}-01`,
    endDate: selectedDate,
  };
}

/**
 * Returns the inclusive full-month range immediately preceding selectedDate's month.
 */
export function getPreviousMonthRange(selectedDate: string): DateRange {
  const { year, month } = parseCalendarDateParts(selectedDate);
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const lastDay = getDaysInMonth(prevYear, prevMonth);
  const ym = formatYearMonth(prevYear, prevMonth);

  return {
    startDate: `${ym}-01`,
    endDate: `${ym}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function isMissingInput(input: unknown): boolean {
  return (
    input === undefined ||
    input === null ||
    (typeof input === "string" && input.trim() === "")
  );
}

export const calendarDateSchema = z
  .string({
    error: (issue) =>
      isMissingInput(issue.input)
        ? "Date is required."
        : "Please enter a valid calendar date in YYYY-MM-DD format.",
  })
  .superRefine((value, ctx) => {
    if (value.trim() === "") {
      ctx.addIssue({
        code: "custom",
        message: "Date is required.",
      });
      return;
    }

    if (!isValidCalendarDate(value)) {
      ctx.addIssue({
        code: "custom",
        message: "Please enter a valid calendar date in YYYY-MM-DD format.",
      });
    }
  });
