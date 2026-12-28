import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useAuthenticatedShell } from "../components/layout/ShellContext";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import type { PublicUser } from "../features/auth/auth.types";
import { DeleteReadingDialog } from "../features/readings/DeleteReadingDialog";
import { ReadingFormDialog } from "../features/readings/ReadingFormDialog";
import {
  buildPaginationItems,
  buildReadingsHistorySearchParams,
  getVisibleReadingRange,
  parseReadingsHistorySearchParams,
  resolvePostMutationPage,
  type ReadingsHistorySearchState,
} from "../features/readings/readings.history";
import { useReadingsHistoryQuery } from "../features/readings/readings.hooks";
import {
  DEFAULT_HISTORY_PAGE_SIZE,
  READING_SLOTS,
  type PaginatedReadingsResponse,
  type Reading,
  type ReadingSlot,
} from "../features/readings/readings.types";
import { isApiError, isNetworkError } from "../lib/api/errors";
import { formatCalendarDate, isValidCalendarDate } from "../lib/date/ist";
import { authKeys, privateKeys } from "../lib/query/client";
import {
  getSessionEpoch,
  isSessionEpochCurrent,
} from "../lib/query/sessionLifecycle";

function describeQueryError(error: unknown): string {
  if (isNetworkError(error) || isApiError(error)) {
    return error.message;
  }
  return "Unable to load readings right now.";
}

export function ReadingsPage() {
  const { user, todayIst } = useAuthenticatedShell();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    page,
    date: dateFilter,
    slot: slotFilter,
  } = useMemo(
    () => parseReadingsHistorySearchParams(searchParams),
    [searchParams]
  );

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingReading, setEditingReading] = useState<Reading | undefined>();
  const [deletingReading, setDeletingReading] = useState<Reading | null>(null);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const viewStateKey = `${user.id}|${page}|${dateFilter}|${slotFilter}`;
  const viewTokenRef = useRef({ key: viewStateKey, token: 0 });
  if (viewTokenRef.current.key !== viewStateKey) {
    viewTokenRef.current = {
      key: viewStateKey,
      token: viewTokenRef.current.token + 1,
    };
  }

  useEffect(() => {
    setIsAddOpen(false);
    setEditingReading(undefined);
    setDeletingReading(null);
  }, [user.id]);

  const updateHistoryParams = useCallback(
    (nextState: ReadingsHistorySearchState, replace = false) => {
      setSearchParams(buildReadingsHistorySearchParams(nextState), { replace });
    },
    [setSearchParams]
  );

  const goToPage = useCallback(
    (nextPage: number, replace = false) => {
      updateHistoryParams(
        { page: Math.max(1, nextPage), date: dateFilter, slot: slotFilter },
        replace
      );
    },
    [updateHistoryParams, dateFilter, slotFilter]
  );

  const clearFilters = useCallback(() => {
    updateHistoryParams({ page: 1, date: "", slot: "ALL" });
  }, [updateHistoryParams]);

  const historyParams = useMemo(
    () => ({
      page,
      limit: DEFAULT_HISTORY_PAGE_SIZE,
      ...(dateFilter.length > 0 ? { date: dateFilter } : {}),
      ...(slotFilter !== "ALL" ? { slot: slotFilter } : {}),
    }),
    [page, dateFilter, slotFilter]
  );

  const historyQueryKey = useMemo(
    () => privateKeys.readingsHistory(user.id, historyParams),
    [user.id, historyParams]
  );

  const readingsQuery = useReadingsHistoryQuery(user.id, historyParams);

  const originEpoch = getSessionEpoch(queryClient);
  const originViewToken = viewTokenRef.current.token;

  const recoverPageAfterMutation = useCallback(() => {
    if (!isMountedRef.current) {
      return;
    }
    if (viewTokenRef.current.token !== originViewToken) {
      return;
    }
    if (!isSessionEpochCurrent(queryClient, originEpoch)) {
      return;
    }
    const activeSessionUser = queryClient.getQueryData<PublicUser | null>(
      authKeys.session()
    );
    if (activeSessionUser?.id !== user.id) {
      return;
    }

    const queryState =
      queryClient.getQueryState<PaginatedReadingsResponse>(historyQueryKey);
    if (
      !queryState ||
      queryState.status !== "success" ||
      queryState.error !== null ||
      queryState.isInvalidated ||
      queryState.fetchStatus !== "idle" ||
      queryState.data === undefined
    ) {
      return;
    }

    const targetPage = resolvePostMutationPage(
      page,
      queryState.data.pagination
    );
    if (targetPage !== page) {
      goToPage(targetPage, true);
    }
  }, [
    queryClient,
    originViewToken,
    originEpoch,
    user.id,
    historyQueryKey,
    page,
    goToPage,
  ]);

  const readings = readingsQuery.data?.readings ?? [];
  const pagination = readingsQuery.data?.pagination;
  const total = pagination?.total ?? 0;
  const totalPages = pagination?.totalPages ?? 0;
  const limit = pagination?.limit ?? DEFAULT_HISTORY_PAGE_SIZE;
  const hasFilters = slotFilter !== "ALL" || dateFilter.length > 0;
  const isOutOfRangePage =
    pagination !== undefined &&
    readings.length === 0 &&
    (total === 0 ? page > 1 : page > totalPages);

  const visibleRange = useMemo(
    () => getVisibleReadingRange(page, limit, readings.length, total),
    [page, limit, readings.length, total]
  );

  const paginationItems = useMemo(
    () => buildPaginationItems(page, totalPages),
    [page, totalPages]
  );

  const totalLabel = total === 1 ? "1 reading" : `${total} readings`;

  return (
    <div className="space-y-5">
      {/* Toolbar: filters + Add reading */}
      <section
        aria-label="Reading filters and actions"
        className="rounded-2xl border border-border bg-surface p-4 sm:p-5 flex flex-col md:flex-row md:items-end justify-between gap-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-xl">
          <div className="space-y-1">
            <label
              htmlFor="readings-date-filter"
              className="block text-xs font-medium text-ink-muted"
            >
              Filter by date
            </label>
            <input
              id="readings-date-filter"
              type="date"
              max={todayIst}
              value={dateFilter}
              onChange={(event) => {
                const nextDate = event.target.value;
                if (nextDate === "" || isValidCalendarDate(nextDate)) {
                  updateHistoryParams({
                    page: 1,
                    date: nextDate,
                    slot: slotFilter,
                  });
                }
              }}
              className="block w-full h-10 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-2 focus:outline-brand/30"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="readings-slot-filter"
              className="block text-xs font-medium text-ink-muted"
            >
              Filter by slot
            </label>
            <select
              id="readings-slot-filter"
              value={slotFilter}
              onChange={(event) => {
                updateHistoryParams({
                  page: 1,
                  date: dateFilter,
                  slot: event.target.value as "ALL" | ReadingSlot,
                });
              }}
              className="block w-full h-10 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-2 focus:outline-brand/30"
            >
              <option value="ALL">All slots</option>
              {READING_SLOTS.map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {hasFilters ? (
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}

          <Button onClick={() => setIsAddOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add reading</span>
          </Button>
        </div>
      </section>

      {/* Content states */}
      {readingsQuery.isPending ? (
        <div
          role="status"
          className="rounded-2xl border border-border bg-surface p-10 flex items-center justify-center gap-2.5 text-sm text-ink-muted"
        >
          <Loader2
            className="h-4 w-4 animate-spin text-brand"
            aria-hidden="true"
          />
          <span>Loading your readings...</span>
        </div>
      ) : readingsQuery.isError ? (
        <div className="rounded-2xl border border-border bg-surface p-6 space-y-4">
          <Alert
            title="Unable to load readings"
            message={describeQueryError(readingsQuery.error)}
          />
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void readingsQuery.refetch()}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retry</span>
            </Button>
            {page > 1 ? (
              <Button variant="ghost" size="sm" onClick={() => goToPage(1)}>
                Go to page 1
              </Button>
            ) : null}
          </div>
        </div>
      ) : isOutOfRangePage ? (
        <section className="rounded-2xl border border-border bg-surface p-8 text-center space-y-3">
          <h2 className="font-heading text-lg font-semibold text-ink">
            Page {page} has no readings
          </h2>
          <p className="text-sm text-ink-muted max-w-md mx-auto">
            {total > 0
              ? `Your matching history has ${totalPages} ${totalPages === 1 ? "page" : "pages"} (${totalLabel}).`
              : hasFilters
                ? "No readings match the selected filters."
                : "You have not recorded any readings yet."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => goToPage(totalPages > 0 ? totalPages : 1)}
            >
              Go to page {totalPages > 0 ? totalPages : 1}
            </Button>
            {totalPages > 1 ? (
              <Button variant="ghost" size="sm" onClick={() => goToPage(1)}>
                Go to page 1
              </Button>
            ) : null}
            {total === 0 && hasFilters ? (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : null}
          </div>
        </section>
      ) : total === 0 && !hasFilters ? (
        <section className="rounded-2xl border border-border bg-surface p-8 sm:p-10 text-center space-y-3">
          <h2 className="font-heading text-xl font-semibold text-ink">
            No readings recorded yet
          </h2>
          <p className="text-sm text-ink-muted max-w-md mx-auto">
            Add your first glucose reading for today or an earlier date to begin
            your history.
          </p>
          <div className="pt-2">
            <Button onClick={() => setIsAddOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add first reading</span>
            </Button>
          </div>
        </section>
      ) : total === 0 ? (
        <section className="rounded-2xl border border-border bg-surface p-8 text-center space-y-3">
          <h2 className="font-heading text-lg font-semibold text-ink">
            No readings match the selected filters
          </h2>
          <p className="text-sm text-ink-muted">
            Clear your date or slot filter to view all recorded readings.
          </p>
          <div>
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          </div>
        </section>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block rounded-2xl border border-border bg-surface overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-muted/60 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  <th scope="col" className="px-5 py-3.5">
                    Date
                  </th>
                  <th scope="col" className="px-5 py-3.5">
                    Slot
                  </th>
                  <th scope="col" className="px-5 py-3.5">
                    Glucose
                  </th>
                  <th scope="col" className="px-5 py-3.5 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {readings.map((reading) => (
                  <tr
                    key={reading.id}
                    className="hover:bg-canvas/70 transition-colors"
                  >
                    <td className="px-5 py-3.5 font-medium text-ink whitespace-nowrap">
                      {formatCalendarDate(reading.date, "pill")}
                    </td>
                    <td className="px-5 py-3.5 text-ink">{reading.slot}</td>
                    <td className="px-5 py-3.5 font-semibold text-ink tabular-nums whitespace-nowrap">
                      {reading.glucoseValue}{" "}
                      <span className="text-xs font-normal text-ink-muted">
                        mg/dL
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingReading(reading)}
                          aria-label={`Edit ${reading.slot} reading on ${reading.date}`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingReading(reading)}
                          aria-label={`Delete ${reading.slot} reading on ${reading.date}`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-danger-border bg-danger-soft px-2.5 text-xs font-medium text-danger hover:bg-danger/10 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="md:hidden space-y-3" aria-label="Reading history">
            {readings.map((reading) => (
              <li
                key={reading.id}
                className="rounded-2xl border border-border bg-surface p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-ink-muted">
                      {formatCalendarDate(reading.date, "pill")}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-ink">
                      {reading.slot}
                    </p>
                  </div>
                  <p className="text-lg font-bold text-ink tabular-nums">
                    {reading.glucoseValue}{" "}
                    <span className="text-xs font-normal text-ink-muted">
                      mg/dL
                    </span>
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1 border-t border-border">
                  <button
                    type="button"
                    onClick={() => setEditingReading(reading)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingReading(reading)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-danger-border bg-danger-soft px-3 text-xs font-medium text-danger hover:bg-danger/10 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {/* Pagination summary and controls */}
      {!readingsQuery.isPending && !readingsQuery.isError && total > 0 ? (
        <nav
          aria-label="Reading history pagination"
          className="rounded-2xl border border-border bg-surface px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-xs sm:text-sm text-ink-muted tabular-nums">
            {readings.length > 0
              ? `Showing ${visibleRange.start}–${visibleRange.end} of ${totalLabel}`
              : `Showing 0 of ${totalLabel}`}{" "}
            ·{" "}
            <span className="font-medium text-ink">
              Page {page} of {totalPages}
            </span>
          </p>

          <div className="flex items-center justify-between sm:justify-end gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() =>
                goToPage(Math.max(1, Math.min(page - 1, totalPages || 1)))
              }
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>Previous</span>
            </Button>

            <div className="hidden sm:inline-flex items-center gap-1">
              {paginationItems.map((item, index) =>
                item === "ellipsis" ? (
                  <span
                    key={`ellipsis-${index}`}
                    aria-hidden="true"
                    className="px-2 text-sm text-ink-subtle select-none"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    aria-label={`Page ${item}`}
                    aria-current={item === page ? "page" : undefined}
                    onClick={() => goToPage(item)}
                    className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2.5 text-sm tabular-nums transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                      item === page
                        ? "border-brand/40 bg-brand-soft text-brand-ink font-semibold"
                        : "border-border bg-surface text-ink hover:bg-surface-muted font-medium"
                    }`}
                  >
                    {item}
                  </button>
                )
              )}
            </div>

            <span className="sm:hidden text-xs font-medium text-ink-muted tabular-nums px-2">
              {page} / {totalPages}
            </span>

            <Button
              variant="secondary"
              size="sm"
              aria-label="Next page"
              disabled={page >= totalPages || totalPages === 0}
              onClick={() => goToPage(page + 1)}
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </nav>
      ) : null}

      <ReadingFormDialog
        isOpen={isAddOpen || editingReading !== undefined}
        onClose={() => {
          setIsAddOpen(false);
          setEditingReading(undefined);
        }}
        onSaved={recoverPageAfterMutation}
        userId={user.id}
        defaultDate={dateFilter.length > 0 ? dateFilter : todayIst}
        reading={editingReading}
      />

      <DeleteReadingDialog
        reading={deletingReading}
        userId={user.id}
        onClose={() => setDeletingReading(null)}
        onDeleted={recoverPageAfterMutation}
      />
    </div>
  );
}
