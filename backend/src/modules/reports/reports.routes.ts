import { Router, type RequestHandler } from "express";
import { createReportsController } from "./reports.controller.js";
import type { ReportsService } from "./reports.service.js";

export interface ReportsRouterOptions {
  readonly reportsService: ReportsService;
  readonly requireAuth: RequestHandler;
}

/**
 * Mounts authenticated /api/reports routes.
 */
export function createReportsRouter(options: ReportsRouterOptions): Router {
  const router = Router();
  const controller = createReportsController(options.reportsService);

  router.use(options.requireAuth);

  router.get("/daily", controller.daily);
  router.get("/month-to-date", controller.monthToDate);
  router.get("/previous-month", controller.previousMonth);

  return router;
}
