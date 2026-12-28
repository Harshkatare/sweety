import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import {
  READING_SLOTS,
  readings,
  type AppDatabase,
  type ReadingRow,
  type ReadingSlot,
} from "../../db/index.js";
import { AppError } from "../../lib/errors.js";
import {
  getTodayIST,
  type CreateReadingInput,
  type UpdateReadingInput,
} from "./readings.schema.js";

const READING_UNIQUE_CONSTRAINT = "readings_user_date_slot_unique";

export interface ReadingsServiceOptions {
  readonly db: AppDatabase;
  readonly now?: () => Date;
}

export interface ReadingListFilters {
  readonly date?: string;
  readonly slot?: ReadingSlot;
}

export interface PaginatedReadingsQuery extends ReadingListFilters {
  readonly page: number;
  readonly limit: number;
}

export interface PaginationMetadata {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export interface PaginatedReadingsResult {
  readonly readings: ReadingRow[];
  readonly pagination: PaginationMetadata;
}

function notFoundError(): AppError {
  return new AppError({
    statusCode: 404,
    code: "READING_NOT_FOUND",
    message: "Reading not found.",
  });
}

function futureDateError(): AppError {
  return new AppError({
    statusCode: 400,
    code: "VALIDATION_ERROR",
    message: "Date cannot be in the future.",
    field: "date",
  });
}

function duplicateSlotError(slot: ReadingSlot): AppError {
  const article = slot.startsWith("After ") ? "an" : "a";
  return new AppError({
    statusCode: 409,
    code: "DUPLICATE_SLOT",
    message: `You already have ${article} ${slot} reading for this date.`,
    field: "slot",
  });
}

function dailyLimitError(): AppError {
  return new AppError({
    statusCode: 409,
    code: "DAILY_LIMIT_REACHED",
    message: "You can add only 4 readings per day.",
    field: "date",
  });
}

function isReadingSlotUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate =
    "cause" in error && error.cause && typeof error.cause === "object"
      ? error.cause
      : error;

  const code = "code" in candidate ? candidate.code : undefined;
  const constraint =
    "constraint" in candidate ? candidate.constraint : undefined;

  return code === "23505" && constraint === READING_UNIQUE_CONSTRAINT;
}

const readingColumns = {
  id: readings.id,
  userId: readings.userId,
  date: readings.date,
  slot: readings.slot,
  glucoseValue: readings.glucoseValue,
  createdAt: readings.createdAt,
  updatedAt: readings.updatedAt,
};

/**
 * Creates the readings service for owner-scoped CRUD operations and conflict mapping.
 */
export function createReadingsService(options: ReadingsServiceOptions) {
  const { db } = options;
  const now = options.now ?? (() => new Date());

  function assertNotFutureDate(date: string): void {
    if (date > getTodayIST(now())) {
      throw futureDateError();
    }
  }

  async function resolveUniqueConflict(
    userId: string,
    targetDate: string,
    targetSlot: ReadingSlot,
    excludeReadingId?: string
  ): Promise<AppError> {
    const conditions = [
      eq(readings.userId, userId),
      eq(readings.date, targetDate),
    ];

    if (excludeReadingId !== undefined) {
      conditions.push(ne(readings.id, excludeReadingId));
    }

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(readings)
      .where(and(...conditions));

    if ((countRow?.count ?? 0) >= READING_SLOTS.length) {
      return dailyLimitError();
    }

    return duplicateSlotError(targetSlot);
  }

  async function createReading(
    userId: string,
    input: CreateReadingInput
  ): Promise<ReadingRow> {
    assertNotFutureDate(input.date);

    try {
      const [created] = await db
        .insert(readings)
        .values({
          userId,
          date: input.date,
          slot: input.slot,
          glucoseValue: input.glucoseValue,
        })
        .returning(readingColumns);

      if (!created) {
        throw new Error("Expected newly created reading row to be returned.");
      }

      return created;
    } catch (error) {
      if (isReadingSlotUniqueViolation(error)) {
        throw await resolveUniqueConflict(userId, input.date, input.slot);
      }
      throw error;
    }
  }

  function buildListWhereClause(
    userId: string,
    filters: ReadingListFilters = {}
  ) {
    const conditions = [eq(readings.userId, userId)];
    if (filters.date !== undefined) {
      conditions.push(eq(readings.date, filters.date));
    }
    if (filters.slot !== undefined) {
      conditions.push(eq(readings.slot, filters.slot));
    }
    return and(...conditions);
  }

  async function listReadings(
    userId: string,
    filters: ReadingListFilters = {}
  ): Promise<ReadingRow[]> {
    return db
      .select(readingColumns)
      .from(readings)
      .where(buildListWhereClause(userId, filters))
      .orderBy(desc(readings.date), asc(readings.slot));
  }

  async function listReadingsPaginated(
    userId: string,
    query: PaginatedReadingsQuery
  ): Promise<PaginatedReadingsResult> {
    const whereClause = buildListWhereClause(userId, query);
    const offset = (query.page - 1) * query.limit;

    // Run count and page query under one read-only repeatable-read snapshot so concurrent writes cannot skew totals vs rows.
    return db.transaction(
      async (tx) => {
        const [countRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(readings)
          .where(whereClause);

        const total = countRow?.count ?? 0;
        const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

        const rows = await tx
          .select(readingColumns)
          .from(readings)
          .where(whereClause)
          .orderBy(desc(readings.date), asc(readings.slot))
          .limit(query.limit)
          .offset(offset);

        return {
          readings: rows,
          pagination: {
            page: query.page,
            limit: query.limit,
            total,
            totalPages,
          },
        };
      },
      {
        isolationLevel: "repeatable read",
        accessMode: "read only",
      }
    );
  }

  async function getReadingById(
    userId: string,
    readingId: string
  ): Promise<ReadingRow> {
    const [reading] = await db
      .select(readingColumns)
      .from(readings)
      .where(and(eq(readings.id, readingId), eq(readings.userId, userId)))
      .limit(1);

    if (!reading) {
      throw notFoundError();
    }

    return reading;
  }

  async function updateReading(
    userId: string,
    readingId: string,
    input: UpdateReadingInput
  ): Promise<ReadingRow> {
    if (input.date !== undefined) {
      assertNotFutureDate(input.date);
    }

    const updateValues: {
      date?: string;
      slot?: ReadingSlot;
      glucoseValue?: number;
      updatedAt: ReturnType<typeof sql>;
    } = {
      updatedAt: sql`now()`,
    };

    if (input.date !== undefined) {
      updateValues.date = input.date;
    }
    if (input.slot !== undefined) {
      updateValues.slot = input.slot;
    }
    if (input.glucoseValue !== undefined) {
      updateValues.glucoseValue = input.glucoseValue;
    }

    try {
      const [updated] = await db
        .update(readings)
        .set(updateValues)
        .where(and(eq(readings.id, readingId), eq(readings.userId, userId)))
        .returning(readingColumns);

      if (!updated) {
        throw notFoundError();
      }

      return updated;
    } catch (error) {
      if (isReadingSlotUniqueViolation(error)) {
        const [existing] = await db
          .select({
            date: readings.date,
            slot: readings.slot,
          })
          .from(readings)
          .where(and(eq(readings.id, readingId), eq(readings.userId, userId)))
          .limit(1);

        if (!existing) {
          throw notFoundError();
        }

        const targetDate = input.date ?? existing.date;
        const targetSlot = input.slot ?? existing.slot;

        throw await resolveUniqueConflict(
          userId,
          targetDate,
          targetSlot,
          readingId
        );
      }
      throw error;
    }
  }

  async function deleteReading(
    userId: string,
    readingId: string
  ): Promise<void> {
    const [deleted] = await db
      .delete(readings)
      .where(and(eq(readings.id, readingId), eq(readings.userId, userId)))
      .returning({ id: readings.id });

    if (!deleted) {
      throw notFoundError();
    }
  }

  return {
    createReading,
    listReadings,
    listReadingsPaginated,
    getReadingById,
    updateReading,
    deleteReading,
  };
}

export type ReadingsService = ReturnType<typeof createReadingsService>;
