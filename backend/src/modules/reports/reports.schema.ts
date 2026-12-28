import { z } from "zod";
import { calendarDateSchema } from "../../lib/date.js";

export const reportQuerySchema = z
  .object({
    date: calendarDateSchema,
  })
  .strict();

export type ReportQueryInput = z.infer<typeof reportQuerySchema>;
