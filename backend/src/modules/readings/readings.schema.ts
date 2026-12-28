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

export const DEFAULT_READINGS_PAGE = 1;
export const DEFAULT_READINGS_LIMIT = 10;
export const MAX_READINGS_LIMIT = 100;

const PG_INT32_MAX = 2_147_483_647;
const POSITIVE_INT_STRING_PATTERN = /^[1-9]\d*$/;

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

function parsePositiveIntQueryParam(
  raw: unknown,
  ctx: z.RefinementCtx,
  options: {
    readonly name: string;
    readonly max: number;
    readonly typeMessage: string;
    readonly rangeMessage: string;
  }
): number | undefined {
  if (raw === undefined) {
    return undefined;
  }

  if (typeof raw !== "string") {
    ctx.addIssue({
      code: "custom",
      message: `${options.name} parameter must not be repeated.`,
    });
    return z.NEVER;
  }

  if (!POSITIVE_INT_STRING_PATTERN.test(raw)) {
    ctx.addIssue({
      code: "custom",
      message: options.typeMessage,
    });
    return z.NEVER;
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > options.max) {
    ctx.addIssue({
      code: "custom",
      message: options.rangeMessage,
    });
    return z.NEVER;
  }

  return parsed;
}

export const listReadingsQuerySchema = z
  .object({
    page: z
      .unknown()
      .transform((raw, ctx) =>
        parsePositiveIntQueryParam(raw, ctx, {
          name: "Page",
          max: PG_INT32_MAX,
          typeMessage: "Page must be a positive whole number.",
          rangeMessage: "Page exceeds the maximum supported range.",
        })
      )
      .optional(),
    limit: z
      .unknown()
      .transform((raw, ctx) =>
        parsePositiveIntQueryParam(raw, ctx, {
          name: "Limit",
          max: MAX_READINGS_LIMIT,
          typeMessage: `Limit must be a whole number between 1 and ${MAX_READINGS_LIMIT}.`,
          rangeMessage: `Limit must be between 1 and ${MAX_READINGS_LIMIT}.`,
        })
      )
      .optional(),
    date: calendarDateSchema.optional(),
    slot: slotSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.page === undefined) {
      return;
    }

    const effectiveLimit = data.limit ?? DEFAULT_READINGS_LIMIT;
    const offset = (data.page - 1) * effectiveLimit;
    if (!Number.isSafeInteger(offset) || offset > PG_INT32_MAX) {
      ctx.addIssue({
        code: "custom",
        path: ["page"],
        message: "Page exceeds the maximum supported range.",
      });
    }
  });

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

export type ListReadingsQueryInput = z.infer<typeof listReadingsQuerySchema>;
export type ReadingParamsInput = z.infer<typeof readingParamsSchema>;
export type CreateReadingInput = z.infer<typeof createReadingSchema>;
export type UpdateReadingInput = z.infer<typeof updateReadingSchema>;
