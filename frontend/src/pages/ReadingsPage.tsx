import { useMemo, useState } from "react";
import { Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { DeleteReadingDialog } from "../features/readings/DeleteReadingDialog";
import { ReadingFormDialog } from "../features/readings/ReadingFormDialog";
import { useReadingsListQuery } from "../features/readings/readings.hooks";
import {
  READING_SLOTS,
  type Reading,
  type ReadingSlot,
} from "../features/readings/readings.types";
import { useAuthenticatedShell } from "../components/layout/ShellContext";
import { isApiError, isNetworkError } from "../lib/api/errors";
import { formatCalendarDate } from "../lib/date/ist";

function describeQueryError(error: unknown): string {
  if (isNetworkError(error) || isApiError(error)) {
    return error.message;
  }
  return "Unable to load readings right now.";
}

export function ReadingsPage() {
  const { user, todayIst } = useAuthenticatedShell();
  const readingsQuery = useReadingsListQuery(user.id);

  const [slotFilter, setSlotFilter] = useState<"ALL" | ReadingSlot>("ALL");
  const [dateFilter, setDateFilter] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingReading, setEditingReading] = useState<Reading | undefined>();
  const [deletingReading, setDeletingReading] = useState<Reading | null>(null);

  const readings = readingsQuery.data ?? [];
  const hasFilters = slotFilter !== "ALL" || dateFilter.length > 0;

  const filteredReadings = useMemo(() => {
    return readings.filter((reading) => {
      if (slotFilter !== "ALL" && reading.slot !== slotFilter) {
        return false;
      }
      if (dateFilter.length > 0 && reading.date !== dateFilter) {
        return false;
      }
      return true;
    });
  }, [readings, slotFilter, dateFilter]);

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
              onChange={(event) => setDateFilter(event.target.value)}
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
              onChange={(event) =>
                setSlotFilter(event.target.value as "ALL" | ReadingSlot)
              }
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
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSlotFilter("ALL");
                setDateFilter("");
              }}
            >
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
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void readingsQuery.refetch()}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </div>
      ) : readings.length === 0 ? (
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
      ) : filteredReadings.length === 0 ? (
        <section className="rounded-2xl border border-border bg-surface p-8 text-center space-y-3">
          <h2 className="font-heading text-lg font-semibold text-ink">
            No readings match the selected filters
          </h2>
          <p className="text-sm text-ink-muted">
            Clear your date or slot filter to view all recorded readings.
          </p>
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSlotFilter("ALL");
                setDateFilter("");
              }}
            >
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
                {filteredReadings.map((reading) => (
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
            {filteredReadings.map((reading) => (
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

      <ReadingFormDialog
        isOpen={isAddOpen || editingReading !== undefined}
        onClose={() => {
          setIsAddOpen(false);
          setEditingReading(undefined);
        }}
        userId={user.id}
        defaultDate={dateFilter.length > 0 ? dateFilter : todayIst}
        reading={editingReading}
      />

      <DeleteReadingDialog
        reading={deletingReading}
        userId={user.id}
        onClose={() => setDeletingReading(null)}
      />
    </div>
  );
}
