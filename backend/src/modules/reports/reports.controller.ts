import type { Request, Response } from "express";
import { AppError } from "../../lib/errors.js";
import { reportQuerySchema } from "./reports.schema.js";
import type { ReportsService } from "./reports.service.js";

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new AppError({
      statusCode: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    });
  }
  return req.user.id;
}

/**
 * Creates HTTP handlers for daily, month-to-date, and previous-month reports.
 */
export function createReportsController(reportsService: ReportsService) {
  async function daily(req: Request, res: Response): Promise<void> {
    const userId = requireUserId(req);
    const { date } = reportQuerySchema.parse(req.query);
    const report = await reportsService.getDailyReport(userId, date);

    res.status(200).json({ report });
  }

  async function monthToDate(req: Request, res: Response): Promise<void> {
    const userId = requireUserId(req);
    const { date } = reportQuerySchema.parse(req.query);
    const report = await reportsService.getMonthToDateReport(userId, date);

    res.status(200).json({ report });
  }

  async function previousMonth(req: Request, res: Response): Promise<void> {
    const userId = requireUserId(req);
    const { date } = reportQuerySchema.parse(req.query);
    const report = await reportsService.getPreviousMonthReport(userId, date);

    res.status(200).json({ report });
  }

  return {
    daily,
    monthToDate,
    previousMonth,
  };
}
