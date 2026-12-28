import { QueryClient } from "@tanstack/react-query";

export const authKeys = {
  all: ["auth"] as const,
  session: () => ["auth", "session"] as const,
};

/**
 * Root key prefix for all user-scoped private domain data (readings, reports).
 */
export const privateKeys = {
  all: ["private"] as const,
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
