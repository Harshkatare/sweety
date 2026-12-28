import { apiRequest } from "../../lib/api/client";
import type {
  DailyReport,
  DailyReportResponse,
  PeriodReportResponse,
  PeriodSummaryReport,
  ReportType,
} from "./reports.types";

async function fetchReportByType<TResponse extends { readonly report: unknown }>(
  type: ReportType,
  date: string,
  signal?: AbortSignal
): Promise<TResponse["report"]> {
  const params = new URLSearchParams({ date });
  const response = await apiRequest<TResponse>(
    `/api/reports/${type}?${params.toString()}`,
    {
      method: "GET",
      ...(signal !== undefined ? { signal } : {}),
    }
  );
  return response.report;
}

export function fetchDailyReport(
  date: string,
  signal?: AbortSignal
): Promise<DailyReport> {
  return fetchReportByType<DailyReportResponse>("daily", date, signal);
}

export function fetchMonthToDateReport(
  date: string,
  signal?: AbortSignal
): Promise<PeriodSummaryReport> {
  return fetchReportByType<PeriodReportResponse>("month-to-date", date, signal);
}

export function fetchPreviousMonthReport(
  date: string,
  signal?: AbortSignal
): Promise<PeriodSummaryReport> {
  return fetchReportByType<PeriodReportResponse>("previous-month", date, signal);
}
