import { useQuery, useQueryClient } from "@tanstack/react-query";
import { privateKeys } from "../../lib/query/client";
import { runSessionScopedQuery } from "../../lib/query/sessionLifecycle";
import {
  fetchDailyReport,
  fetchMonthToDateReport,
  fetchPreviousMonthReport,
} from "./reports.api";

export function useDailyReportQuery(userId: string, date: string) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: privateKeys.dailyReport(userId, date),
    queryFn: ({ signal }) =>
      runSessionScopedQuery(queryClient, () => fetchDailyReport(date, signal)),
  });
}

export function useMonthToDateReportQuery(
  userId: string,
  date: string,
  enabled = true
) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: privateKeys.monthToDateReport(userId, date),
    enabled,
    queryFn: ({ signal }) =>
      runSessionScopedQuery(queryClient, () =>
        fetchMonthToDateReport(date, signal)
      ),
  });
}

export function usePreviousMonthReportQuery(
  userId: string,
  date: string,
  enabled = true
) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: privateKeys.previousMonthReport(userId, date),
    enabled,
    queryFn: ({ signal }) =>
      runSessionScopedQuery(queryClient, () =>
        fetchPreviousMonthReport(date, signal)
      ),
  });
}
