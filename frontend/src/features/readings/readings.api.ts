import { apiRequest } from "../../lib/api/client";
import type {
  CreateReadingInput,
  DailyReport,
  DailyReportResponse,
  Reading,
  ReadingResponse,
  ReadingsListResponse,
  UpdateReadingInput,
} from "./readings.types";

export async function listReadings(signal?: AbortSignal): Promise<Reading[]> {
  const response = await apiRequest<ReadingsListResponse>("/api/readings", {
    method: "GET",
    ...(signal !== undefined ? { signal } : {}),
  });
  return response.readings;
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

export async function fetchDailyReport(
  date: string,
  signal?: AbortSignal
): Promise<DailyReport> {
  const params = new URLSearchParams({ date });
  const response = await apiRequest<DailyReportResponse>(
    `/api/reports/daily?${params.toString()}`,
    {
      method: "GET",
      ...(signal !== undefined ? { signal } : {}),
    }
  );
  return response.report;
}
