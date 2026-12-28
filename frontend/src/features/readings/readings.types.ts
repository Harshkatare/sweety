export const GLUCOSE_MIN_VALUE = 40;
export const GLUCOSE_MAX_VALUE = 600;

/**
 * Permitted measurement slots in backend chronological and display order.
 */
export const READING_SLOTS = [
  "Morning (fasting)",
  "After breakfast",
  "After lunch",
  "After dinner",
] as const;

export type ReadingSlot = (typeof READING_SLOTS)[number];

export interface Reading {
  readonly id: string;
  readonly userId: string;
  readonly date: string;
  readonly slot: ReadingSlot;
  readonly glucoseValue: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateReadingInput {
  readonly date: string;
  readonly slot: ReadingSlot;
  readonly glucoseValue: number;
}

export interface UpdateReadingInput {
  readonly date?: string;
  readonly slot?: ReadingSlot;
  readonly glucoseValue?: number;
}

export interface ReadingResponse {
  readonly reading: Reading;
}

export interface ReadingsListResponse {
  readonly readings: Reading[];
}

export type {
  DailyReport,
  DailyReportResponse,
} from "../reports/reports.types";
