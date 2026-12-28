import { isValidCalendarDate } from "../../lib/date/ist";
import {
  DEFAULT_HISTORY_PAGE_SIZE,
  READING_SLOTS,
  type PaginationMetadata,
  type ReadingSlot,
} from "./readings.types";

const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
const PG_INT32_MAX = 2_147_483_647;

export interface ReadingsHistorySearchState {
  readonly page: number;
  readonly date: string;
  readonly slot: "ALL" | ReadingSlot;
}

export type PaginationItem = number | "ellipsis";

/**
 * Parses and sanitizes reading history query parameters from the URL.
 */
export function parseReadingsHistorySearchParams(
  searchParams: URLSearchParams
): ReadingsHistorySearchState {
  const rawPage = searchParams.get("page");
  let page = 1;
  if (rawPage && POSITIVE_INT_PATTERN.test(rawPage)) {
    const parsed = Number(rawPage);
    const offset = (parsed - 1) * DEFAULT_HISTORY_PAGE_SIZE;
    if (
      Number.isSafeInteger(parsed) &&
      Number.isSafeInteger(offset) &&
      offset <= PG_INT32_MAX
    ) {
      page = parsed;
    }
  }

  const rawDate = searchParams.get("date");
  const date = rawDate && isValidCalendarDate(rawDate) ? rawDate : "";

  const rawSlot = searchParams.get("slot");
  const slot: "ALL" | ReadingSlot =
    rawSlot && (READING_SLOTS as readonly string[]).includes(rawSlot)
      ? (rawSlot as ReadingSlot)
      : "ALL";

  return { page, date, slot };
}

/**
 * Serializes history pagination and filter state, omitting default values.
 */
export function buildReadingsHistorySearchParams(
  state: ReadingsHistorySearchState
): URLSearchParams {
  const params = new URLSearchParams();
  if (state.page > 1) {
    params.set("page", String(state.page));
  }
  if (state.date.length > 0) {
    params.set("date", state.date);
  }
  if (state.slot !== "ALL") {
    params.set("slot", state.slot);
  }
  return params;
}

/**
 * Computes the 1-based visible record range for the active page.
 */
export function getVisibleReadingRange(
  page: number,
  limit: number,
  itemCount: number,
  total: number
): { readonly start: number; readonly end: number } {
  if (itemCount === 0 || total === 0) {
    return { start: 0, end: 0 };
  }

  const start = (page - 1) * limit + 1;
  const end = Math.min(total, start + itemCount - 1);
  return { start, end };
}

/**
 * Determines the valid page from authoritative server pagination metadata after a mutation.
 */
export function resolvePostMutationPage(
  currentPage: number,
  pagination: PaginationMetadata
): number {
  if (pagination.total === 0 || pagination.totalPages === 0) {
    return 1;
  }

  if (currentPage > pagination.totalPages) {
    return pagination.totalPages;
  }

  return Math.max(1, currentPage);
}

/**
 * Builds page numbers and ellipsis markers for compact accessible pagination navigation.
 */
export function buildPaginationItems(
  currentPage: number,
  totalPages: number
): PaginationItem[] {
  if (totalPages <= 0) {
    return [];
  }

  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const anchorPage = Math.min(Math.max(currentPage, 1), totalPages);
  const pages = new Set<number>([1, totalPages]);

  if (anchorPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  } else if (anchorPage >= totalPages - 2) {
    pages.add(totalPages - 3);
    pages.add(totalPages - 2);
    pages.add(totalPages - 1);
  } else {
    pages.add(anchorPage - 1);
    pages.add(anchorPage);
    pages.add(anchorPage + 1);
  }

  const sorted = [...pages]
    .filter((pageNum) => pageNum >= 1 && pageNum <= totalPages)
    .sort((a, b) => a - b);

  const items: PaginationItem[] = [];
  for (let index = 0; index < sorted.length; index++) {
    const pageNum = sorted[index]!;
    const prev = sorted[index - 1];
    if (prev !== undefined && pageNum - prev > 1) {
      items.push("ellipsis");
    }
    items.push(pageNum);
  }

  return items;
}
