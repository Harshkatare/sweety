import { apiRequest } from "../../lib/api/client";
import {
  DEFAULT_HISTORY_PAGE_SIZE,
  type CreateReadingInput,
  type PaginatedReadingsResponse,
  type Reading,
  type ReadingResponse,
  type ReadingsHistoryQueryParams,
  type ReadingsListResponse,
  type UpdateReadingInput,
} from "./readings.types";

export { fetchDailyReport } from "../reports/reports.api";

export async function listReadings(signal?: AbortSignal): Promise<Reading[]> {
  const response = await apiRequest<ReadingsListResponse>("/api/readings", {
    method: "GET",
    ...(signal !== undefined ? { signal } : {}),
  });
  return response.readings;
}

export async function listReadingsPaginated(
  params: ReadingsHistoryQueryParams,
  signal?: AbortSignal
): Promise<PaginatedReadingsResponse> {
  const searchParams = new URLSearchParams();
  searchParams.set("page", String(params.page));
  searchParams.set(
    "limit",
    String(params.limit ?? DEFAULT_HISTORY_PAGE_SIZE)
  );
  if (params.date) {
    searchParams.set("date", params.date);
  }
  if (params.slot) {
    searchParams.set("slot", params.slot);
  }

  return apiRequest<PaginatedReadingsResponse>(
    `/api/readings?${searchParams.toString()}`,
    {
      method: "GET",
      ...(signal !== undefined ? { signal } : {}),
    }
  );
}

export async function getReadingById(
  id: string,
  signal?: AbortSignal
): Promise<Reading> {
  const response = await apiRequest<ReadingResponse>(
    `/api/readings/${encodeURIComponent(id)}`,
    {
      method: "GET",
      ...(signal !== undefined ? { signal } : {}),
    }
  );
  return response.reading;
}

export async function createReading(
  input: CreateReadingInput
): Promise<Reading> {
  const response = await apiRequest<ReadingResponse>("/api/readings", {
    method: "POST",
    body: input,
  });
  return response.reading;
}

export async function updateReading(
  id: string,
  input: UpdateReadingInput
): Promise<Reading> {
  const response = await apiRequest<ReadingResponse>(
    `/api/readings/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: input,
    }
  );
  return response.reading;
}

export async function deleteReading(id: string): Promise<void> {
  await apiRequest<void>(`/api/readings/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
