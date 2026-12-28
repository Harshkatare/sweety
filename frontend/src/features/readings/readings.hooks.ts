import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { isApiError } from "../../lib/api/errors";
import { authKeys, privateKeys } from "../../lib/query/client";
import {
  createReading,
  deleteReading,
  fetchDailyReport,
  getReadingById,
  listReadings,
  updateReading,
} from "./readings.api";
import type {
  CreateReadingInput,
  Reading,
  UpdateReadingInput,
} from "./readings.types";

async function handlePotentialSessionLoss(
  queryClient: QueryClient,
  error: unknown
): Promise<void> {
  if (isApiError(error) && error.status === 401) {
    await queryClient.invalidateQueries({ queryKey: authKeys.session() });
  }
}

export async function invalidateReadingCaches(
  queryClient: QueryClient,
  userId: string,
  options: {
    readonly readingId?: string;
    readonly removeDetail?: boolean;
  } = {}
): Promise<void> {
  const tasks: Promise<unknown>[] = [
    queryClient.invalidateQueries({ queryKey: privateKeys.readings(userId) }),
    queryClient.invalidateQueries({ queryKey: privateKeys.reports(userId) }),
  ];

  if (options.readingId) {
    const detailKey = privateKeys.readingDetail(userId, options.readingId);
    if (options.removeDetail) {
      queryClient.removeQueries({ queryKey: detailKey });
    } else {
      tasks.push(queryClient.invalidateQueries({ queryKey: detailKey }));
    }
  }

  await Promise.all(tasks);
}

export function useReadingsListQuery(userId: string) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: privateKeys.readings(userId),
    queryFn: async ({ signal }) => {
      try {
        return await listReadings(signal);
      } catch (error) {
        await handlePotentialSessionLoss(queryClient, error);
        throw error;
      }
    },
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
    queryFn: async ({ signal }) => {
      try {
        return await getReadingById(readingId!, signal);
      } catch (error) {
        await handlePotentialSessionLoss(queryClient, error);
        throw error;
      }
    },
  });
}

export function useDailyReportQuery(userId: string, date: string) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: privateKeys.dailyReport(userId, date),
    queryFn: async ({ signal }) => {
      try {
        return await fetchDailyReport(date, signal);
      } catch (error) {
        await handlePotentialSessionLoss(queryClient, error);
        throw error;
      }
    },
  });
}

export function useCreateReadingMutation(userId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateReadingInput) => createReading(input),
    onSuccess: async (created) => {
      queryClient.setQueryData(
        privateKeys.readingDetail(userId, created.id),
        created
      );
      await invalidateReadingCaches(queryClient, userId);
    },
    onError: (error) => handlePotentialSessionLoss(queryClient, error),
  });
}

export interface UpdateReadingVariables {
  readonly id: string;
  readonly input: UpdateReadingInput;
}

export function useUpdateReadingMutation(userId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: UpdateReadingVariables) =>
      updateReading(id, input),
    onSuccess: async (updated) => {
      queryClient.setQueryData(
        privateKeys.readingDetail(userId, updated.id),
        updated
      );
      await invalidateReadingCaches(queryClient, userId, {
        readingId: updated.id,
      });
    },
    onError: (error) => handlePotentialSessionLoss(queryClient, error),
  });
}

export function useDeleteReadingMutation(userId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deleteReading(id),
    onSuccess: async (_data, deletedId) => {
      await invalidateReadingCaches(queryClient, userId, {
        readingId: deletedId,
        removeDetail: true,
      });
    },
    onError: (error) => handlePotentialSessionLoss(queryClient, error),
  });
}
