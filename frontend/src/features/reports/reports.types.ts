import type { Reading } from "../readings/readings.types";

export const REPORT_TYPES = [
  "daily",
  "month-to-date",
  "previous-month",
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];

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
  readonly unit: "mg/dL";
  readonly readings: Reading[];
}

export interface PeriodSummaryReport extends ReportSummary {
  readonly type: "month-to-date" | "previous-month";
  readonly selectedDate: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly unit: "mg/dL";
}

export type AnyReport = DailyReport | PeriodSummaryReport;

export interface DailyReportResponse {
  readonly report: DailyReport;
}

export interface PeriodReportResponse {
  readonly report: PeriodSummaryReport;
}
