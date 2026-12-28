import { z } from "zod";
import {
  GLUCOSE_MAX_VALUE,
  GLUCOSE_MIN_VALUE,
  READING_SLOTS,
} from "../../db/schema.js";

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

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

function isMissingInput(input: unknown): boolean {
  return (
    input === undefined ||
    input === null ||
    (typeof input === "string" && input.trim() === "")
  );
}

const dateSchema = z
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

const slotSchema = z.enum(READING_SLOTS, {
  error: (issue) =>
    isMissingInput(issue.input)
      ? "Please select a reading slot."
      : "Please select a valid reading slot.",
});

const glucoseValueSchema = z
  .number({
    error: (issue) =>
      isMissingInput(issue.input)
        ? "Please enter a glucose value."
        : `Value must be a whole number between ${GLUCOSE_MIN_VALUE} and ${GLUCOSE_MAX_VALUE} mg/dl.`,
  })
  .finite(
    `Value must be a whole number between ${GLUCOSE_MIN_VALUE} and ${GLUCOSE_MAX_VALUE} mg/dl.`
  )
  .int(
    `Value must be a whole number between ${GLUCOSE_MIN_VALUE} and ${GLUCOSE_MAX_VALUE} mg/dl.`
  )
  .min(
    GLUCOSE_MIN_VALUE,
    `Value must be between ${GLUCOSE_MIN_VALUE} and ${GLUCOSE_MAX_VALUE} mg/dl.`
  )
  .max(
    GLUCOSE_MAX_VALUE,
    `Value must be between ${GLUCOSE_MIN_VALUE} and ${GLUCOSE_MAX_VALUE} mg/dl.`
  );

export const readingParamsSchema = z.object({
  id: z.uuid({ error: "Invalid reading ID format." }),
});

export const createReadingSchema = z
  .object({
    date: dateSchema,
    slot: slotSchema,
    glucoseValue: glucoseValueSchema,
  })
  .strict();

export const updateReadingSchema = z
  .object({
    date: dateSchema.optional(),
    slot: slotSchema.optional(),
    glucoseValue: glucoseValueSchema.optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.date !== undefined ||
      data.slot !== undefined ||
      data.glucoseValue !== undefined,
    {
      message: "At least one field must be provided.",
    }
  );

export type ReadingParamsInput = z.infer<typeof readingParamsSchema>;
export type CreateReadingInput = z.infer<typeof createReadingSchema>;
export type UpdateReadingInput = z.infer<typeof updateReadingSchema>;
