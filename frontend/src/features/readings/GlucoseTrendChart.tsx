import {
  Area,
  AreaChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Loader2, RefreshCw } from "lucide-react";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { formatCalendarDate } from "../../lib/date/ist";
import { type ChartPeriod, type ChartPoint } from "./readings.chart";

export interface GlucoseTrendChartProps {
  readonly points: readonly ChartPoint[];
  readonly period: ChartPeriod;
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly errorMessage?: string;
  readonly onRetry: () => void;
}

interface CustomTooltipProps {
  readonly active?: boolean;
  readonly payload?: readonly { readonly payload: ChartPoint }[];
}

function ChartTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const point = payload[0]?.payload;
  if (!point) {
    return null;
  }

  return (
    <div className="rounded-xl border border-border bg-surface px-3.5 py-2.5 shadow-md text-xs space-y-0.5">
      <p className="font-semibold text-ink">
        {formatCalendarDate(point.date, "medium")} · {point.slot}
      </p>
      <p className="text-brand-ink font-bold text-sm tabular-nums">
        {point.glucoseValue} mg/dL
      </p>
    </div>
  );
}

interface CustomDotLabelProps {
  readonly x?: number | string;
  readonly y?: number | string;
  readonly value?: number | string;
}

function ValueBadgeLabel({ x, y, value }: CustomDotLabelProps) {
  const cx = Number(x);
  const cy = Number(y);
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || value === undefined) {
    return null;
  }

  return (
    <g transform={`translate(${cx}, ${cy - 20})`}>
      <rect
        x={-20}
        y={-12}
        width={40}
        height={22}
        rx={7}
        fill="#dcece0"
      />
      <text
        x={0}
        y={3}
        textAnchor="middle"
        fill="#16492d"
        fontSize={12}
        fontWeight={600}
      >
        {value}
      </text>
    </g>
  );
}

export function GlucoseTrendChart({
  points,
  period,
  isLoading,
  isError,
  errorMessage,
  onRetry,
}: GlucoseTrendChartProps) {
  if (isLoading) {
    return (
      <div
        role="status"
        className="h-60 rounded-2xl bg-canvas/50 flex items-center justify-center gap-2.5 text-sm text-ink-muted"
      >
        <Loader2
          className="h-4 w-4 animate-spin text-brand"
          aria-hidden="true"
        />
        <span>Loading glucose trend...</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="h-60 flex flex-col justify-center gap-3">
        <Alert
          title="Unable to load trend data"
          message={errorMessage ?? "Could not fetch readings for the chart."}
        />
        <div>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </div>
      </div>
    );
  }

  if (points.length === 0) {
    return (
      <div className="h-60 rounded-2xl border border-dashed border-border-strong bg-canvas/60 px-6 flex flex-col items-center justify-center text-center">
        <p className="text-sm font-medium text-ink">
          No readings recorded for this period
        </p>
        <p className="mt-1 text-xs text-ink-muted max-w-sm">
          Recorded measurements appear in chronological order without filling in
          missing slots.
        </p>
      </div>
    );
  }

  const showInlineBadges = period === "today" || points.length <= 6;
  const chartData = [...points];

  return (
    <div
      role="region"
      aria-label="Glucose trend chart"
      className="h-64 w-full pt-2"
    >
      <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={220}>
        <AreaChart
          data={chartData}
          margin={{ top: 30, right: 16, left: 0, bottom: 4 }}
        >
          <defs>
            <linearGradient id="sweety-glucose-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#247348" stopOpacity={0.22} />
              <stop offset="100%" stopColor="#dcece0" stopOpacity={0.02} />
            </linearGradient>
          </defs>

          <CartesianGrid
            stroke="#e3e9e2"
            strokeDasharray="3 3"
            vertical={false}
          />
          <XAxis
            dataKey="label"
            padding={{ left: 28, right: 28 }}
            tick={{ fill: "#5b6b61", fontSize: 12 }}
            axisLine={{ stroke: "#e3e9e2" }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <YAxis
            domain={["auto", "auto"]}
            padding={{ top: 18, bottom: 10 }}
            tick={{ fill: "#5b6b61", fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            unit=""
          />
          <Tooltip content={<ChartTooltip />} />
          <Area
            type="monotone"
            dataKey="glucoseValue"
            name="Glucose (mg/dL)"
            stroke="#1e6b43"
            strokeWidth={2.5}
            fill="url(#sweety-glucose-fill)"
            dot={{
              r: 4.5,
              fill: "#ffffff",
              stroke: "#1e6b43",
              strokeWidth: 2.5,
            }}
            activeDot={{
              r: 6,
              fill: "#1e6b43",
              stroke: "#ffffff",
              strokeWidth: 2,
            }}
            isAnimationActive={false}
          >
            {showInlineBadges ? (
              <LabelList dataKey="glucoseValue" content={<ValueBadgeLabel />} />
            ) : null}
          </Area>
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
