import type { Request, Response } from "express";
import { AppError } from "../../lib/errors.js";
import {
  createReadingSchema,
  DEFAULT_READINGS_LIMIT,
  DEFAULT_READINGS_PAGE,
  listReadingsQuerySchema,
  readingParamsSchema,
  updateReadingSchema,
} from "./readings.schema.js";
import type { ReadingsService } from "./readings.service.js";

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
 * Creates HTTP handlers for creating, listing, retrieving, updating, and deleting readings.
 */
export function createReadingsController(readingsService: ReadingsService) {
  async function create(req: Request, res: Response): Promise<void> {
    const userId = requireUserId(req);
    const input = createReadingSchema.parse(req.body);
    const reading = await readingsService.createReading(userId, input);

    res.status(201).json({ reading });
  }

  async function list(req: Request, res: Response): Promise<void> {
    const userId = requireUserId(req);
    const query = listReadingsQuerySchema.parse(req.query);
    const filters = {
      ...(query.date !== undefined ? { date: query.date } : {}),
      ...(query.slot !== undefined ? { slot: query.slot } : {}),
    };

    if (query.page !== undefined || query.limit !== undefined) {
      const result = await readingsService.listReadingsPaginated(userId, {
        ...filters,
        page: query.page ?? DEFAULT_READINGS_PAGE,
        limit: query.limit ?? DEFAULT_READINGS_LIMIT,
      });

      res.status(200).json(result);
      return;
    }

    const readings = await readingsService.listReadings(userId, filters);

    res.status(200).json({ readings });
  }

  async function getById(req: Request, res: Response): Promise<void> {
    const userId = requireUserId(req);
    const { id } = readingParamsSchema.parse(req.params);
    const reading = await readingsService.getReadingById(userId, id);

    res.status(200).json({ reading });
  }

  async function update(req: Request, res: Response): Promise<void> {
    const userId = requireUserId(req);
    const { id } = readingParamsSchema.parse(req.params);
    const input = updateReadingSchema.parse(req.body);
    const reading = await readingsService.updateReading(userId, id, input);

    res.status(200).json({ reading });
  }

  async function remove(req: Request, res: Response): Promise<void> {
    const userId = requireUserId(req);
    const { id } = readingParamsSchema.parse(req.params);
    await readingsService.deleteReading(userId, id);

    res.status(204).end();
  }

  return {
    create,
    list,
    getById,
    update,
    remove,
  };
}
