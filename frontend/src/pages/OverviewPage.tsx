import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Calendar,
  ChevronRight,
  Coffee,
  Droplet,
  Layers,
  Loader2,
  Moon,
  Plus,
  RefreshCw,
  Sunrise,
  Utensils,
} from "lucide-react";
import { HealthNoteSprout } from "../components/brand/BotanicalArt";
import { SweetyLeafIcon } from "../components/brand/BrandLogo";
import { useAuthenticatedShell } from "../components/layout/ShellContext";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { GlucoseTrendChart } from "../features/readings/GlucoseTrendChart";
import { ReadingFormDialog } from "../features/readings/ReadingFormDialog";
import {
  buildChartSeries,
  computePreviousDayDelta,
  formatAverageMgDl,
  type ChartPeriod,
} from "../features/readings/readings.chart";
import {
  useDailyReportQuery,
  useReadingsListQuery,
} from "../features/readings/readings.hooks";
import {
  READING_SLOTS,
  type Reading,
  type ReadingSlot,
} from "../features/readings/readings.types";
import { isApiError, isNetworkError } from "../lib/api/errors";
import { formatCalendarDate, shiftCalendarDate } from "../lib/date/ist";

const SLOT_ICONS: Record<ReadingSlot, typeof Sunrise> = {
  "Morning (fasting)": Sunrise,
  "After breakfast": Coffee,
  "After lunch": Utensils,
  "After dinner": Moon,
};

function getErrorText(error: unknown): string {
  if (isNetworkError(error) || isApiError(error)) {
    return error.message;
  }
  return "Unable to load data right now.";
}

export function OverviewPage() {
  const { user, todayIst, selectedDate } = useAuthenticatedShell();
  const isTodaySelected = selectedDate === todayIst;
  const previousDate = shiftCalendarDate(selectedDate, -1);

  const dailyQuery = useDailyReportQuery(user.id, selectedDate);
  const previousDailyQuery = useDailyReportQuery(user.id, previousDate);
  const readingsListQuery = useReadingsListQuery(user.id);

  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>("today");
  const [dialogState, setDialogState] = useState<{
    readonly open: boolean;
    readonly slot?: ReadingSlot;
    readonly reading?: Reading;
  }>({ open: false });

  const dailyReport = dailyQuery.data;
  const dayReadings = dailyReport?.readings ?? [];

  const readingsBySlot = useMemo(() => {
    const map = new Map<ReadingSlot, Reading>();
    for (const item of dayReadings) {
      map.set(item.slot, item);
    }
    return map;
  }, [dayReadings]);

  const firstAvailableSlot =
    READING_SLOTS.find((slot) => !readingsBySlot.has(slot)) ?? READING_SLOTS[0];

  const previousDelta = dailyQuery.isError
    ? null
    : computePreviousDayDelta(
        dailyReport?.average ?? null,
        previousDailyQuery.data?.average ?? null
      );

  const chartSourceReadings =
    chartPeriod === "today" ? dayReadings : (readingsListQuery.data ?? []);
  const chartPoints = useMemo(
    () => buildChartSeries(chartSourceReadings, selectedDate, chartPeriod),
    [chartSourceReadings, selectedDate, chartPeriod]
  );

  const chartLoading =
    chartPeriod === "today"
      ? dailyQuery.isPending
      : readingsListQuery.isPending;
  const chartError =
    chartPeriod === "today" ? dailyQuery.isError : readingsListQuery.isError;
  const chartErrorMessage =
    chartPeriod === "today"
      ? dailyQuery.isError
        ? getErrorText(dailyQuery.error)
        : undefined
      : readingsListQuery.isError
        ? getErrorText(readingsListQuery.error)
        : undefined;

  const selectedDateShort = formatCalendarDate(selectedDate, "medium");

  const quickReports = [
    {
      title: "Daily report",
      description: "Readings and statistics for a selected day.",
      bg: "bg-pastel-green",
      iconColor: "text-brand",
      icon: Calendar,
      to: `/reports?type=daily&date=${encodeURIComponent(selectedDate)}`,
    },
    {
      title: "Month-to-date",
      description: "From the 1st of this month to a selected date.",
      bg: "bg-pastel-blue",
      iconColor: "text-[#2b6cb0]",
      icon: Activity,
      to: `/reports?type=month-to-date&date=${encodeURIComponent(selectedDate)}`,
    },
    {
      title: "Monthly report",
      description: "Complete statistics for the previous month.",
      bg: "bg-pastel-lavender",
      iconColor: "text-[#6b46c1]",
      icon: BarChart3,
      to: `/reports?type=previous-month&date=${encodeURIComponent(selectedDate)}`,
    },
  ] as const;

  const periodTabs: readonly { readonly id: ChartPeriod; readonly label: string }[] = [
    { id: "today", label: isTodaySelected ? "Today" : "Selected day" },
    { id: "7d", label: "7 Days" },
    { id: "month", label: "This Month" },
  ];

  return (
    <div className="space-y-5">
      {/* Top 4 pastel summary cards */}
      <section
        aria-label="Daily glucose summary"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-pastel-green rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4">
          <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
            <Droplet className="h-5 w-5 text-brand" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Average</p>
            <p className="mt-0.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
              {dailyQuery.isPending
                ? "…"
                : dailyQuery.isError
                  ? "—"
                  : formatAverageMgDl(dailyReport?.average ?? null)}
              <span className="ml-1 text-xs font-medium text-ink-muted">
                mg/dL
              </span>
            </p>
            {previousDelta !== null ? (
              <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                {previousDelta > 0 ? `+${previousDelta.toFixed(1)}` : previousDelta.toFixed(1)}{" "}
                {isTodaySelected ? "vs. yesterday" : "vs. previous day"}
              </p>
            ) : null}
          </div>
        </div>

        <div className="bg-pastel-pink rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4">
          <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
            <ArrowUp className="h-5 w-5 text-[#c4453d]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Highest</p>
            <p className="mt-0.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
              {dailyQuery.isPending
                ? "…"
                : dailyQuery.isError
                  ? "—"
                  : (dailyReport?.highest ?? "—")}
              <span className="ml-1 text-xs font-medium text-ink-muted">
                mg/dL
              </span>
            </p>
          </div>
        </div>

        <div className="bg-pastel-blue rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4">
          <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
            <ArrowDown className="h-5 w-5 text-[#2b6cb0]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Lowest</p>
            <p className="mt-0.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
              {dailyQuery.isPending
                ? "…"
                : dailyQuery.isError
                  ? "—"
                  : (dailyReport?.lowest ?? "—")}
              <span className="ml-1 text-xs font-medium text-ink-muted">
                mg/dL
              </span>
            </p>
          </div>
        </div>

        <div className="bg-pastel-lavender rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4">
          <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
            <Layers className="h-5 w-5 text-[#6b46c1]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Readings</p>
            <p className="mt-0.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
              {dailyQuery.isPending
                ? "…"
                : dailyQuery.isError || !dailyReport
                  ? "— / 4"
                  : `${dailyReport.count} / 4`}
            </p>
            <p className="mt-0.5 text-xs text-ink-subtle">
              {dailyQuery.isError
                ? "Unavailable"
                : isTodaySelected
                  ? "Today"
                  : selectedDateShort}
            </p>
          </div>
        </div>
      </section>

      {/* Middle grid: Glucose trend + Daily readings panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section
          aria-label="Glucose trend"
          className="xl:col-span-8 rounded-2xl border border-border bg-surface p-5 sm:p-6 flex flex-col justify-between"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Activity
                className="h-5 w-5 text-brand mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Glucose trend
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  {chartPeriod === "today"
                    ? isTodaySelected
                      ? "Your readings throughout the day."
                      : `Recorded readings on ${selectedDateShort}.`
                    : chartPeriod === "7d"
                      ? `7 days ending ${selectedDateShort}.`
                      : `Month to ${selectedDateShort}.`}
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Chart time period"
              className="inline-flex rounded-full bg-surface-muted p-1 text-xs font-medium text-ink-muted"
            >
              {periodTabs.map((tab) => {
                const isActive = chartPeriod === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setChartPeriod(tab.id)}
                    className={`rounded-full px-3 py-1 transition-colors cursor-pointer ${
                      isActive
                        ? "bg-brand-soft text-brand-ink font-semibold"
                        : "hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4">
            <GlucoseTrendChart
              points={chartPoints}
              period={chartPeriod}
              isLoading={chartLoading}
              isError={chartError}
              errorMessage={chartErrorMessage}
              onRetry={() => {
                if (chartPeriod === "today") {
                  void dailyQuery.refetch();
                } else {
                  void readingsListQuery.refetch();
                }
              }}
            />
          </div>
        </section>

        <section
          aria-label="Day readings panel"
          className="xl:col-span-4 rounded-2xl border border-border bg-surface p-5 sm:p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-brand" aria-hidden="true" />
                <h2 className="text-base font-semibold text-ink">
                  {isTodaySelected
                    ? "Today's readings"
                    : `Readings · ${formatCalendarDate(selectedDate, "short")}`}
                </h2>
              </div>
              {dailyReport ? (
                <span className="text-xs text-ink-muted tabular-nums">
                  {dailyReport.count}/4
                </span>
              ) : null}
            </div>

            {dailyQuery.isPending ? (
              <div
                role="status"
                className="py-10 flex items-center justify-center gap-2 text-sm text-ink-muted"
              >
                <Loader2
                  className="h-4 w-4 animate-spin text-brand"
                  aria-hidden="true"
                />
                <span>Loading slots...</span>
              </div>
            ) : dailyQuery.isError ? (
              <div className="mt-4 space-y-3">
                <Alert
                  title="Failed to load day's readings"
                  message={getErrorText(dailyQuery.error)}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void dailyQuery.refetch()}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Retry</span>
                </Button>
              </div>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {READING_SLOTS.map((slot) => {
                  const Icon = SLOT_ICONS[slot];
                  const entry = readingsBySlot.get(slot);
                  const isHighest =
                    entry !== undefined &&
                    dailyReport?.highest !== null &&
                    entry.glucoseValue === dailyReport?.highest &&
                    dayReadings.length > 1;

                  return (
                    <li key={slot}>
                      <button
                        type="button"
                        onClick={() =>
                          entry
                            ? setDialogState({ open: true, reading: entry })
                            : setDialogState({ open: true, slot })
                        }
                        className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm transition-colors cursor-pointer text-left ${
                          isHighest
                            ? "bg-pastel-pink/80 hover:bg-pastel-pink"
                            : "bg-surface-muted/80 hover:bg-surface-muted"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 text-ink min-w-0">
                          <Icon
                            className="h-4 w-4 text-brand shrink-0"
                            aria-hidden="true"
                          />
                          <span className="font-medium truncate">{slot}</span>
                        </span>

                        {entry ? (
                          <span className="font-semibold text-ink tabular-nums shrink-0 ml-2">
                            {entry.glucoseValue}{" "}
                            <span className="text-xs font-normal text-ink-muted">
                              mg/dL
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-ink-subtle shrink-0 ml-2">
                            — mg/dL
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="mt-5">
            <Button
              onClick={() =>
                setDialogState({ open: true, slot: firstAvailableSlot })
              }
              className="w-full"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add reading</span>
            </Button>
          </div>
        </section>
      </div>

      {/* Bottom grid: Quick reports + Botanical Health note */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section
          aria-label="Quick reports"
          className="xl:col-span-8 rounded-2xl border border-border bg-surface p-5 sm:p-6"
        >
          <div className="flex items-start gap-2.5">
            <BarChart3
              className="h-5 w-5 text-brand mt-0.5"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-base font-semibold text-ink">Quick reports</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                View your glucose data for different periods.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            {quickReports.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.title}
                  to={item.to}
                  className={`${item.bg} group rounded-2xl border border-border/60 p-4 transition-colors hover:border-border-strong flex flex-col justify-between`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <Icon
                        className={`h-4 w-4 ${item.iconColor}`}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-semibold text-ink">
                        {item.title}
                      </span>
                    </span>
                    <ChevronRight
                      className="h-4 w-4 text-ink-muted group-hover:translate-x-0.5 transition-transform"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-2 text-xs text-ink-muted leading-relaxed">
                    {item.description}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>

        <aside
          aria-label="Health note"
          className="xl:col-span-4 rounded-2xl border border-border bg-pastel-green/80 p-5 sm:p-6 relative overflow-hidden min-h-[176px]"
        >
          <div className="relative z-10 max-w-[16rem]">
            <div className="flex items-center gap-2">
              <SweetyLeafIcon className="h-5 w-5" />
              <h2 className="text-base font-semibold text-ink">Health note</h2>
            </div>
            <p className="mt-2.5 text-sm text-ink-muted leading-relaxed">
              Record your readings consistently and share them with your
              healthcare provider for better insights.
            </p>
          </div>

          <HealthNoteSprout className="absolute bottom-0 right-0 h-28 w-28" />
        </aside>
      </div>

      <ReadingFormDialog
        isOpen={dialogState.open}
        onClose={() => setDialogState({ open: false })}
        userId={user.id}
        defaultDate={selectedDate}
        defaultSlot={dialogState.slot}
        reading={dialogState.reading}
      />
    </div>
  );
}
