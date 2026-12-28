import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  Droplet,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useAuthenticatedShell } from "../components/layout/ShellContext";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { GlucoseTrendChart } from "../features/readings/GlucoseTrendChart";
import { ReadingFormDialog } from "../features/readings/ReadingFormDialog";
import { formatAverageMgDl } from "../features/readings/readings.chart";
import { useReadingsListQuery } from "../features/readings/readings.hooks";
import type { Reading } from "../features/readings/readings.types";
import {
  useDailyReportQuery,
  useMonthToDateReportQuery,
  usePreviousMonthReportQuery,
} from "../features/reports/reports.hooks";
import type {
  AnyReport,
  DailyReport,
  ReportType,
} from "../features/reports/reports.types";
import {
  buildReportChartPoints,
  formatMonthYearLabel,
  formatReportRange,
  getExpectedReportBounds,
  parseReportSearchParams,
} from "../features/reports/reports.utils";
import { isApiError, isNetworkError } from "../lib/api/errors";
import { formatCalendarDate } from "../lib/date/ist";

function getErrorText(error: unknown): string {
  if (isNetworkError(error) || isApiError(error)) {
    return error.message;
  }
  return "Unable to load report data right now.";
}

const REPORT_META: readonly {
  readonly id: ReportType;
  readonly label: string;
  readonly icon: typeof Calendar;
}[] = [
  { id: "daily", label: "Daily report", icon: Calendar },
  { id: "month-to-date", label: "Month-to-date", icon: Activity },
  { id: "previous-month", label: "Previous month", icon: BarChart3 },
];

export function ReportsPage() {
  const { user, todayIst } = useAuthenticatedShell();
  const [searchParams, setSearchParams] = useSearchParams();

  const { type: activeType, date: selectedDate } = useMemo(
    () => parseReportSearchParams(searchParams, todayIst),
    [searchParams, todayIst]
  );

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingReading, setEditingReading] = useState<Reading | undefined>();

  const dailyQuery = useDailyReportQuery(user.id, selectedDate);
  const monthToDateQuery = useMonthToDateReportQuery(
    user.id,
    selectedDate,
    activeType === "month-to-date"
  );
  const previousMonthQuery = usePreviousMonthReportQuery(
    user.id,
    selectedDate,
    activeType === "previous-month"
  );
  const readingsListQuery = useReadingsListQuery(user.id);

  const activeQuery =
    activeType === "daily"
      ? dailyQuery
      : activeType === "month-to-date"
        ? monthToDateQuery
        : previousMonthQuery;

  const activeReport: AnyReport | undefined = activeQuery.data;
  const fallbackBounds = getExpectedReportBounds(activeType, selectedDate);
  const periodStart = activeReport?.startDate ?? fallbackBounds.startDate;
  const periodEnd = activeReport?.endDate ?? fallbackBounds.endDate;
  const rangeLabel = formatReportRange(periodStart, periodEnd);

  const activeTitle =
    activeType === "daily"
      ? "Daily report"
      : activeType === "month-to-date"
        ? "Month-to-date report"
        : `Previous month · ${formatMonthYearLabel(periodStart)}`;

  const chartPoints = useMemo(() => {
    if (activeType === "daily") {
      const daily = activeReport as DailyReport | undefined;
      return buildReportChartPoints(
        daily?.readings ?? [],
        periodStart,
        periodEnd,
        "daily"
      );
    }
    return buildReportChartPoints(
      readingsListQuery.data ?? [],
      periodStart,
      periodEnd,
      activeType
    );
  }, [activeType, activeReport, readingsListQuery.data, periodStart, periodEnd]);

  function updateSelection(nextType: ReportType, nextDate: string) {
    setSearchParams({ type: nextType, date: nextDate });
  }

  return (
    <div className="space-y-5">
      {/* Controls bar: report type tabs + IST selected date */}
      <section
        aria-label="Report controls"
        className="rounded-2xl border border-border bg-surface p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div
          role="tablist"
          aria-label="Report period"
          className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1"
        >
          {REPORT_META.map(({ id, label, icon: Icon }) => {
            const isSelected = activeType === id;
            const bounds = getExpectedReportBounds(id, selectedDate);
            const subLabel =
              id === "previous-month"
                ? formatMonthYearLabel(bounds.startDate)
                : formatReportRange(bounds.startDate, bounds.endDate);

            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => updateSelection(id, selectedDate)}
                className={`rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? "border-brand/40 bg-brand-soft text-brand-ink"
                    : "border-border bg-canvas/70 text-ink hover:bg-surface-muted"
                }`}
              >
                <div className="flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="text-sm font-semibold">{label}</span>
                </div>
                <p className="mt-1 text-xs text-ink-muted truncate">
                  {subLabel}
                </p>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <div className="space-y-1">
            <label
              htmlFor="reports-selected-date"
              className="block text-xs font-medium text-ink-muted"
            >
              Selected date (IST)
            </label>
            <input
              id="reports-selected-date"
              type="date"
              max={todayIst}
              value={selectedDate}
              onChange={(event) => {
                if (
                  event.target.value &&
                  event.target.value <= todayIst
                ) {
                  updateSelection(activeType, event.target.value);
                }
              }}
              className="block h-10 rounded-xl border border-border-strong bg-surface px-3 text-sm text-ink focus:border-brand focus:outline-2 focus:outline-brand/30"
            />
          </div>

          {selectedDate !== todayIst ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => updateSelection(activeType, todayIst)}
            >
              Today
            </Button>
          ) : null}
        </div>
      </section>

      {/* Active report summary header + 4 statistics */}
      <section
        aria-label={activeTitle}
        className="rounded-2xl border border-border bg-surface p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-xl font-semibold text-ink">
              {activeTitle}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Period: <span className="font-medium text-ink">{rangeLabel}</span>{" "}
              · Unit: mg/dL
            </p>
          </div>

          {activeType === "daily" ? (
            <Button size="sm" onClick={() => setIsAddOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add reading</span>
            </Button>
          ) : null}
        </div>

        {activeQuery.isPending ? (
          <div
            role="status"
            className="py-10 flex items-center justify-center gap-2.5 text-sm text-ink-muted"
          >
            <Loader2
              className="h-4 w-4 animate-spin text-brand"
              aria-hidden="true"
            />
            <span>Loading report...</span>
          </div>
        ) : activeQuery.isError ? (
          <div className="space-y-3">
            <Alert
              title="Unable to load report"
              message={getErrorText(activeQuery.error)}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void activeQuery.refetch()}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retry</span>
            </Button>
          </div>
        ) : activeReport ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-pastel-green rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
                  <Droplet className="h-5 w-5 text-brand" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-medium text-ink-muted">Average</p>
                  <p className="mt-0.5 text-2xl font-bold text-ink tabular-nums">
                    {formatAverageMgDl(activeReport.average)}
                    <span className="ml-1 text-xs font-medium text-ink-muted">
                      mg/dL
                    </span>
                  </p>
                </div>
              </div>

              <div className="bg-pastel-pink rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
                  <ArrowUp
                    className="h-5 w-5 text-[#c4453d]"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <p className="text-xs font-medium text-ink-muted">Highest</p>
                  <p className="mt-0.5 text-2xl font-bold text-ink tabular-nums">
                    {activeReport.highest ?? "—"}
                    <span className="ml-1 text-xs font-medium text-ink-muted">
                      mg/dL
                    </span>
                  </p>
                </div>
              </div>

              <div className="bg-pastel-blue rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
                  <ArrowDown
                    className="h-5 w-5 text-[#2b6cb0]"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <p className="text-xs font-medium text-ink-muted">Lowest</p>
                  <p className="mt-0.5 text-2xl font-bold text-ink tabular-nums">
                    {activeReport.lowest ?? "—"}
                    <span className="ml-1 text-xs font-medium text-ink-muted">
                      mg/dL
                    </span>
                  </p>
                </div>
              </div>

              <div className="bg-pastel-lavender rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
                  <Layers
                    className="h-5 w-5 text-[#6b46c1]"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <p className="text-xs font-medium text-ink-muted">
                    Total readings
                  </p>
                  <p className="mt-0.5 text-2xl font-bold text-ink tabular-nums">
                    {activeReport.count}
                  </p>
                </div>
              </div>
            </div>

            {activeReport.count === 0 ? (
              <div className="rounded-2xl border border-dashed border-border-strong bg-canvas/70 px-6 py-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-ink">
                  No readings recorded for this period
                </p>
                <p className="text-xs text-ink-muted">
                  No measurements fall between{" "}
                  {formatCalendarDate(periodStart, "medium")} and{" "}
                  {formatCalendarDate(periodEnd, "medium")}.
                </p>
              </div>
            ) : null}
          </>
        ) : null}
      </section>

      {/* Trend chart and Daily slot breakdown */}
      {activeReport && activeReport.count > 0 ? (
        <div
          className={`grid grid-cols-1 ${
            activeType === "daily" ? "xl:grid-cols-12" : ""
          } gap-5`}
        >
          <section
            aria-label="Period readings trend"
            className={`${
              activeType === "daily" ? "xl:col-span-7" : ""
            } rounded-2xl border border-border bg-surface p-5 sm:p-6`}
          >
            <h3 className="text-base font-semibold text-ink">
              Recorded readings in period
            </h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              Actual measurements plotted chronologically ({rangeLabel}).
            </p>
            <div className="mt-3">
              <GlucoseTrendChart
                points={chartPoints}
                period={activeType === "daily" ? "today" : "month"}
                isLoading={
                  activeType !== "daily" && readingsListQuery.isPending
                }
                isError={activeType !== "daily" && readingsListQuery.isError}
                errorMessage={
                  readingsListQuery.isError
                    ? getErrorText(readingsListQuery.error)
                    : undefined
                }
                onRetry={() => void readingsListQuery.refetch()}
              />
            </div>
          </section>

          {activeType === "daily" ? (
            <section
              aria-label="Daily readings breakdown"
              className="xl:col-span-5 rounded-2xl border border-border bg-surface p-5 sm:p-6"
            >
              <h3 className="text-base font-semibold text-ink">
                Readings for {formatCalendarDate(selectedDate, "medium")}
              </h3>
              <p className="mt-0.5 text-xs text-ink-muted">
                Listed in chronological slot order.
              </p>

              <ul className="mt-4 space-y-2.5">
                {(activeReport as DailyReport).readings.map((reading) => (
                  <li
                    key={reading.id}
                    className="flex items-center justify-between rounded-xl bg-surface-muted/80 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium text-ink">{reading.slot}</p>
                      <p className="text-xs text-ink-muted tabular-nums">
                        {reading.glucoseValue} mg/dL
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingReading(reading)}
                      aria-label={`Edit ${reading.slot} reading`}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      <ReadingFormDialog
        isOpen={isAddOpen || editingReading !== undefined}
        onClose={() => {
          setIsAddOpen(false);
          setEditingReading(undefined);
        }}
        userId={user.id}
        defaultDate={selectedDate}
        reading={editingReading}
      />
    </div>
  );
}
