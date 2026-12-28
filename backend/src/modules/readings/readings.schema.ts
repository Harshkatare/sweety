import { z } from "zod";
import {
  GLUCOSE_MAX_VALUE,
  GLUCOSE_MIN_VALUE,
  READING_SLOTS,
} from "../../db/schema.js";
import {
  calendarDateSchema,
  getTodayIST,
  isMissingInput,
  isValidCalendarDate,
} from "../../lib/date.js";

export { getTodayIST, isValidCalendarDate };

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
    date: calendarDateSchema,
    slot: slotSchema,
    glucoseValue: glucoseValueSchema,
  })
  .strict();

export const updateReadingSchema = z
  .object({
    date: calendarDateSchema.optional(),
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
