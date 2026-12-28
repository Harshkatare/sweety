import { z } from "zod";
import { getTodayIST, isValidCalendarDate } from "../../lib/date/ist";
import {
  GLUCOSE_MAX_VALUE,
  GLUCOSE_MIN_VALUE,
  READING_SLOTS,
} from "./readings.types";

export const readingFormSchema = z.object({
  date: z
    .string()
    .trim()
    .min(1, "Date is required.")
    .refine(
      (value) => isValidCalendarDate(value),
      "Please enter a valid calendar date in YYYY-MM-DD format."
    )
    .refine(
      (value) => value <= getTodayIST(),
      "Date cannot be in the future."
    ),
  slot: z.enum(READING_SLOTS, {
    error: "Please select a reading slot.",
  }),
  glucoseValue: z
    .string()
    .trim()
    .superRefine((raw, ctx) => {
      if (raw.length === 0) {
        ctx.addIssue({
          code: "custom",
          message: "Please enter a glucose value.",
        });
        return;
      }

      if (!/^\d+$/.test(raw)) {
        ctx.addIssue({
          code: "custom",
          message: `Value must be a whole number between ${GLUCOSE_MIN_VALUE} and ${GLUCOSE_MAX_VALUE} mg/dL.`,
        });
        return;
      }

      const num = Number(raw);
      if (
        !Number.isInteger(num) ||
        num < GLUCOSE_MIN_VALUE ||
        num > GLUCOSE_MAX_VALUE
      ) {
        ctx.addIssue({
          code: "custom",
          message: `Value must be between ${GLUCOSE_MIN_VALUE} and ${GLUCOSE_MAX_VALUE} mg/dL.`,
        });
      }
    }),
});

export type ReadingFormValues = z.infer<typeof readingFormSchema>;
