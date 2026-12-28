import { QueryClient } from "@tanstack/react-query";

export const authKeys = {
  all: ["auth"] as const,
  session: () => ["auth", "session"] as const,
};

export interface ReadingsHistoryKeyParams {
  readonly page: number;
  readonly limit: number;
  readonly date?: string;
  readonly slot?: string;
}

/**
 * Root key prefix for all user-scoped private domain data, partitioned by userId.
 */
export const privateKeys = {
  all: ["private"] as const,
  user: (userId: string) => ["private", userId] as const,
  readings: (userId: string) => ["private", userId, "readings"] as const,
  readingsHistory: (userId: string, params?: ReadingsHistoryKeyParams) =>
    params
      ? (["private", userId, "readings", "history", params] as const)
      : (["private", userId, "readings", "history"] as const),
  readingDetail: (userId: string, readingId: string) =>
    ["private", userId, "readings", "detail", readingId] as const,
  reports: (userId: string) => ["private", userId, "reports"] as const,
  dailyReport: (userId: string, date: string) =>
    ["private", userId, "reports", "daily", date] as const,
  monthToDateReport: (userId: string, date: string) =>
    ["private", userId, "reports", "month-to-date", date] as const,
  previousMonthReport: (userId: string, date: string) =>
    ["private", userId, "reports", "previous-month", date] as const,
};

/**
 * Cancels in-flight private queries before removing cached user data.
 */
export async function clearPrivateQueries(
  queryClient: QueryClient
): Promise<void> {
  await queryClient.cancelQueries({ queryKey: privateKeys.all });
  queryClient.removeQueries({ queryKey: privateKeys.all });
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 60_000,
      },
      mutations: {
        retry: false,
      },
    },
  });
}
