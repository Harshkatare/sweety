import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { readings, type AppDatabase, type ReadingRow } from "../../db/index.js";
import {
  getMonthToDateRange,
  getPreviousMonthRange,
  getTodayIST,
} from "../../lib/date.js";
import { AppError } from "../../lib/errors.js";

export const REPORT_UNIT = "mg/dL" as const;

export interface ReportsServiceOptions {
  readonly db: AppDatabase;
  readonly now?: () => Date;
}

export interface ReportSummary {
  readonly highest: number | null;
  readonly lowest: number | null;
  readonly average: number | null;
  readonly count: number;
}

export interface DailyReport extends ReportSummary {
  readonly type: "daily";
  readonly selectedDate: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly unit: typeof REPORT_UNIT;
  readonly readings: ReadingRow[];
}

export interface PeriodSummaryReport extends ReportSummary {
  readonly type: "month-to-date" | "previous-month";
  readonly selectedDate: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly unit: typeof REPORT_UNIT;
}

interface AggregateRow {
  readonly highest: number | string | null;
  readonly lowest: number | string | null;
  readonly average: number | string | null;
  readonly count: number | string;
}

function futureDateError(): AppError {
  return new AppError({
    statusCode: 400,
    code: "VALIDATION_ERROR",
    message: "Date cannot be in the future.",
    field: "date",
  });
}

function toNullableNumber(
  value: number | string | null | undefined
): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function toReportSummary(row: AggregateRow | undefined): ReportSummary {
  const count = row ? Number(row.count) : 0;
  if (!row || count === 0) {
    return {
      highest: null,
      lowest: null,
      average: null,
      count: 0,
    };
  }

  return {
    highest: toNullableNumber(row.highest),
    lowest: toNullableNumber(row.lowest),
    average: toNullableNumber(row.average),
    count,
  };
}

/**
 * Creates the reports service for owner-scoped daily, month-to-date, and previous-month summaries.
 */
export function createReportsService(options: ReportsServiceOptions) {
  const { db } = options;
  const now = options.now ?? (() => new Date());

  function assertNotFutureDate(selectedDate: string): void {
    if (selectedDate > getTodayIST(now())) {
      throw futureDateError();
    }
  }

  async function getRangeSummary(
    userId: string,
    startDate: string,
    endDate: string
  ): Promise<ReportSummary> {
    const [row] = await db
      .select({
        highest: sql<number | null>`max(${readings.glucoseValue})::int`,
        lowest: sql<number | null>`min(${readings.glucoseValue})::int`,
        average: sql<string | null>`round(avg(${readings.glucoseValue}), 1)::text`,
        count: sql<number>`count(*)::int`,
      })
      .from(readings)
      .where(
        and(
          eq(readings.userId, userId),
          gte(readings.date, startDate),
          lte(readings.date, endDate)
        )
      );

    return toReportSummary(row);
  }

  async function getDailyReport(
    userId: string,
    selectedDate: string
  ): Promise<DailyReport> {
    assertNotFutureDate(selectedDate);

    // Compute readings and aggregates in one query so both reflect the same PostgreSQL snapshot.
    const rows = await db
      .select({
        id: readings.id,
        userId: readings.userId,
        date: readings.date,
        slot: readings.slot,
        glucoseValue: readings.glucoseValue,
        createdAt: readings.createdAt,
        updatedAt: readings.updatedAt,
        highest: sql<number | null>`max(${readings.glucoseValue}) over ()::int`,
        lowest: sql<number | null>`min(${readings.glucoseValue}) over ()::int`,
        average: sql<string | null>`round(avg(${readings.glucoseValue}) over (), 1)::text`,
        count: sql<number>`count(*) over ()::int`,
      })
      .from(readings)
      .where(and(eq(readings.userId, userId), eq(readings.date, selectedDate)))
      .orderBy(asc(readings.slot));

    const summary = toReportSummary(rows[0]);
    const dailyReadings: ReadingRow[] = rows.map(
      ({
        id,
        userId: ownerId,
        date,
        slot,
        glucoseValue,
        createdAt,
        updatedAt,
      }) => ({
        id,
        userId: ownerId,
        date,
        slot,
        glucoseValue,
        createdAt,
        updatedAt,
      })
    );

    return {
      type: "daily",
      selectedDate,
      startDate: selectedDate,
      endDate: selectedDate,
      unit: REPORT_UNIT,
      ...summary,
      readings: dailyReadings,
    };
  }

  async function getMonthToDateReport(
    userId: string,
    selectedDate: string
  ): Promise<PeriodSummaryReport> {
    assertNotFutureDate(selectedDate);
    const { startDate, endDate } = getMonthToDateRange(selectedDate);
    const summary = await getRangeSummary(userId, startDate, endDate);

    return {
      type: "month-to-date",
      selectedDate,
      startDate,
      endDate,
      unit: REPORT_UNIT,
      ...summary,
    };
  }

  async function getPreviousMonthReport(
    userId: string,
    selectedDate: string
  ): Promise<PeriodSummaryReport> {
    assertNotFutureDate(selectedDate);
    const { startDate, endDate } = getPreviousMonthRange(selectedDate);
    const summary = await getRangeSummary(userId, startDate, endDate);

    return {
      type: "previous-month",
      selectedDate,
      startDate,
      endDate,
      unit: REPORT_UNIT,
      ...summary,
    };
  }

  return {
    getDailyReport,
    getMonthToDateReport,
    getPreviousMonthReport,
  };
}

export type ReportsService = ReturnType<typeof createReportsService>;
