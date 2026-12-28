import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { authKeys, privateKeys } from "../../lib/query/client";
import {
  getSessionEpoch,
  handleSessionScopedUnauthorized,
  isSessionEpochCurrent,
  runSessionScopedQuery,
} from "../../lib/query/sessionLifecycle";
import type { PublicUser } from "../auth/auth.types";
import {
  createReading,
  deleteReading,
  getReadingById,
  listReadings,
  listReadingsPaginated,
  updateReading,
} from "./readings.api";
import {
  DEFAULT_HISTORY_PAGE_SIZE,
  type CreateReadingInput,
  type Reading,
  type ReadingsHistoryQueryParams,
  type UpdateReadingInput,
} from "./readings.types";

export { useDailyReportQuery } from "../reports/reports.hooks";

function isActiveSessionForUser(
  queryClient: QueryClient,
  userId: string,
  originEpoch: number | undefined
): boolean {
  if (!isSessionEpochCurrent(queryClient, originEpoch)) {
    return false;
  }
  const currentUser = queryClient.getQueryData<PublicUser | null>(
    authKeys.session()
  );
  return currentUser?.id === userId;
}

export async function invalidateReadingCaches(
  queryClient: QueryClient,
  userId: string,
  options: {
    readonly readingId?: string;
    readonly removeDetail?: boolean;
  } = {}
): Promise<void> {
  if (options.readingId && options.removeDetail) {
    // Remove deleted detail cache before invalidating the readings prefix so it is not refetched as a 404.
    queryClient.removeQueries({
      queryKey: privateKeys.readingDetail(userId, options.readingId),
    });
  }

  // privateKeys.readings(userId) matches the list, paginated history, and reading detail queries.
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: privateKeys.readings(userId) }),
    queryClient.invalidateQueries({ queryKey: privateKeys.reports(userId) }),
  ]);
}

export function useReadingsListQuery(userId: string) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: privateKeys.readings(userId),
    queryFn: ({ signal }) =>
      runSessionScopedQuery(queryClient, () => listReadings(signal)),
  });
}

export function useReadingsHistoryQuery(
  userId: string,
  params: ReadingsHistoryQueryParams
) {
  const queryClient = useQueryClient();
  const normalizedParams = {
    page: params.page,
    limit: params.limit ?? DEFAULT_HISTORY_PAGE_SIZE,
    ...(params.date ? { date: params.date } : {}),
    ...(params.slot ? { slot: params.slot } : {}),
  };

  return useQuery({
    queryKey: privateKeys.readingsHistory(userId, normalizedParams),
    queryFn: ({ signal }) =>
      runSessionScopedQuery(queryClient, () =>
        listReadingsPaginated(normalizedParams, signal)
      ),
  });
}

export function useReadingDetailQuery(
  userId: string,
  readingId: string | undefined,
  initialReading?: Reading
) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: privateKeys.readingDetail(userId, readingId ?? ""),
    enabled: Boolean(readingId),
    ...(initialReading !== undefined ? { initialData: initialReading } : {}),
    queryFn: ({ signal }) =>
      runSessionScopedQuery(queryClient, () =>
        getReadingById(readingId!, signal)
      ),
  });
}

interface SessionMutationContext {
  readonly originEpoch: number;
}

export function useCreateReadingMutation(userId: string) {
  const queryClient = useQueryClient();

  return useMutation<Reading, unknown, CreateReadingInput, SessionMutationContext>({
    mutationFn: (input) => createReading(input),
    onMutate: () => ({ originEpoch: getSessionEpoch(queryClient) }),
    onSuccess: async (created, _variables, context) => {
      if (!isActiveSessionForUser(queryClient, userId, context?.originEpoch)) {
        return;
      }
      queryClient.setQueryData(
        privateKeys.readingDetail(userId, created.id),
        created
      );
      await invalidateReadingCaches(queryClient, userId);
    },
    onError: (error, _variables, context) =>
      handleSessionScopedUnauthorized(queryClient, context?.originEpoch, error),
  });
}

export interface UpdateReadingVariables {
  readonly id: string;
  readonly input: UpdateReadingInput;
}

export function useUpdateReadingMutation(userId: string) {
  const queryClient = useQueryClient();

  return useMutation<
    Reading,
    unknown,
    UpdateReadingVariables,
    SessionMutationContext
  >({
    mutationFn: ({ id, input }) => updateReading(id, input),
    onMutate: () => ({ originEpoch: getSessionEpoch(queryClient) }),
    onSuccess: async (updated, _variables, context) => {
      if (!isActiveSessionForUser(queryClient, userId, context?.originEpoch)) {
        return;
      }
      queryClient.setQueryData(
        privateKeys.readingDetail(userId, updated.id),
        updated
      );
      await invalidateReadingCaches(queryClient, userId, {
        readingId: updated.id,
      });
    },
    onError: (error, _variables, context) =>
      handleSessionScopedUnauthorized(queryClient, context?.originEpoch, error),
  });
}

export function useDeleteReadingMutation(userId: string) {
  const queryClient = useQueryClient();

  return useMutation<void, unknown, string, SessionMutationContext>({
    mutationFn: (id) => deleteReading(id),
    onMutate: () => ({ originEpoch: getSessionEpoch(queryClient) }),
    onSuccess: async (_data, deletedId, context) => {
      if (!isActiveSessionForUser(queryClient, userId, context?.originEpoch)) {
        return;
      }
      await invalidateReadingCaches(queryClient, userId, {
        readingId: deletedId,
        removeDetail: true,
      });
    },
    onError: (error, _variables, context) =>
      handleSessionScopedUnauthorized(queryClient, context?.originEpoch, error),
  });
}
