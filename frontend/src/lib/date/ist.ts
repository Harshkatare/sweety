const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Kolkata (IST).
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
 * Returns true only for real calendar dates in strict YYYY-MM-DD form.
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
 * Shifts a YYYY-MM-DD calendar date by deltaDays without local timezone drift.
 */
export function shiftCalendarDate(date: string, deltaDays: number): string {
  if (!isValidCalendarDate(date)) {
    throw new Error(`Invalid calendar date: ${date}`);
  }

  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));

  const y = String(shifted.getUTCFullYear()).padStart(4, "0");
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns the first day of the calendar month (YYYY-MM-01) for a YYYY-MM-DD date.
 */
export function getMonthStartDate(date: string): string {
  if (!isValidCalendarDate(date)) {
    throw new Error(`Invalid calendar date: ${date}`);
  }
  return `${date.slice(0, 7)}-01`;
}

/**
 * Formats a YYYY-MM-DD calendar date in UTC so display never shifts across browser timezones.
 */
export function formatCalendarDate(
  date: string,
  style: "pill" | "medium" | "short" = "pill"
): string {
  if (!isValidCalendarDate(date)) {
    return date;
  }

  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  if (style === "short") {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
    }).format(utcDate);
  }

  if (style === "medium") {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(utcDate);
  }

  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(utcDate);
}

export function getGreetingForIst(now: Date = new Date()): string {
  const hourString = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    hour12: false,
  }).format(now);
  const hour = Number(hourString);

  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
