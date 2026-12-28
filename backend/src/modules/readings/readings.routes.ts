import { Router, type RequestHandler } from "express";
import { createReadingsController } from "./readings.controller.js";
import type { ReadingsService } from "./readings.service.js";

export interface ReadingsRouterOptions {
  readonly readingsService: ReadingsService;
  readonly requireAuth: RequestHandler;
}

/**
 * Mounts authenticated /api/readings routes.
 */
export function createReadingsRouter(options: ReadingsRouterOptions): Router {
  const router = Router();
  const controller = createReadingsController(options.readingsService);

  router.use(options.requireAuth);

  router.post("/", controller.create);
  router.get("/", controller.list);
  router.get("/:id", controller.getById);
  router.patch("/:id", controller.update);
  router.delete("/:id", controller.remove);

  return router;
}
