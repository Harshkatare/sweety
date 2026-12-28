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
  Moon,
  Plus,
  Sunrise,
  Utensils,
} from "lucide-react";
import { SweetyLeafIcon } from "../components/brand/BrandLogo";
import { HealthNoteSprout } from "../components/brand/BotanicalArt";

const STAT_PLACEHOLDERS = [
  {
    label: "Average",
    value: "--",
    unit: "mg/dl",
    note: "Pending M4.3",
    bg: "bg-pastel-green",
    iconColor: "text-brand",
    icon: Droplet,
  },
  {
    label: "Highest",
    value: "--",
    unit: "mg/dl",
    note: "Pending M4.3",
    bg: "bg-pastel-pink",
    iconColor: "text-[#c4453d]",
    icon: ArrowUp,
  },
  {
    label: "Lowest",
    value: "--",
    unit: "mg/dl",
    note: "Pending M4.3",
    bg: "bg-pastel-blue",
    iconColor: "text-[#2b6cb0]",
    icon: ArrowDown,
  },
  {
    label: "Readings",
    value: "-- / 4",
    unit: "",
    note: "Pending M4.2",
    bg: "bg-pastel-lavender",
    iconColor: "text-[#6b46c1]",
    icon: Layers,
  },
] as const;

const SLOT_PLACEHOLDERS = [
  { label: "Morning (fasting)", icon: Sunrise },
  { label: "After breakfast", icon: Coffee },
  { label: "After lunch", icon: Utensils },
  { label: "After dinner", icon: Moon },
] as const;

const QUICK_REPORTS = [
  {
    title: "Daily report",
    description: "Readings and statistics for a selected day.",
    bg: "bg-pastel-green",
    iconColor: "text-brand",
    icon: Calendar,
  },
  {
    title: "Month-to-date",
    description: "From the 1st of this month to a selected date.",
    bg: "bg-pastel-blue",
    iconColor: "text-[#2b6cb0]",
    icon: Activity,
  },
  {
    title: "Monthly report",
    description: "Complete statistics for the previous month.",
    bg: "bg-pastel-lavender",
    iconColor: "text-[#6b46c1]",
    icon: BarChart3,
  },
] as const;

export function OverviewPage() {
  return (
    <div className="space-y-5">
      {/* Top 4 pastel summary cards */}
      <section aria-label="Summary placeholders" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {STAT_PLACEHOLDERS.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className={`${card.bg} rounded-2xl border border-border/70 px-5 py-4 flex items-center gap-4`}
            >
              <div className="h-10 w-10 rounded-xl bg-surface/80 flex items-center justify-center shrink-0">
                <Icon className={`h-5 w-5 ${card.iconColor}`} aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink-muted">{card.label}</p>
                <p className="mt-0.5 text-2xl font-bold tracking-tight text-ink tabular-nums">
                  {card.value}
                  {card.unit ? (
                    <span className="ml-1 text-xs font-medium text-ink-muted">
                      {card.unit}
                    </span>
                  ) : null}
                </p>
                <p className="mt-0.5 text-xs text-ink-subtle">{card.note}</p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Middle grid: Glucose trend + Today's readings */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section
          aria-label="Glucose trend placeholder"
          className="xl:col-span-8 rounded-2xl border border-border bg-surface p-5 sm:p-6 flex flex-col justify-between"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Activity className="h-5 w-5 text-brand mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Glucose trend
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Your readings throughout the day.
                </p>
              </div>
            </div>

            <div className="inline-flex rounded-full bg-surface-muted p-1 text-xs font-medium text-ink-muted">
              <span className="rounded-full bg-brand-soft text-brand-ink px-3 py-1">
                Today
              </span>
              <span className="px-3 py-1">7 Days</span>
              <span className="px-3 py-1">This Month</span>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-dashed border-border-strong bg-canvas/70 px-6 py-12 text-center">
            <p className="text-sm font-medium text-ink">
              Overview workspace ready (M4.1)
            </p>
            <p className="mt-1 text-xs text-ink-muted max-w-md mx-auto leading-relaxed">
              Live daily chart data and historical trends will connect once
              readings (M4.2) and reporting endpoints (M4.3) are wired.
            </p>
          </div>
        </section>

        <section
          aria-label="Today's readings placeholder"
          className="xl:col-span-4 rounded-2xl border border-border bg-surface p-5 sm:p-6 flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-brand" aria-hidden="true" />
              <h2 className="text-base font-semibold text-ink">
                Today&apos;s readings
              </h2>
            </div>

            <ul className="mt-4 space-y-2.5">
              {SLOT_PLACEHOLDERS.map(({ label, icon: Icon }) => (
                <li
                  key={label}
                  className="flex items-center justify-between rounded-xl bg-surface-muted/80 px-3.5 py-2.5 text-sm"
                >
                  <span className="flex items-center gap-2.5 text-ink">
                    <Icon
                      className="h-4 w-4 text-brand shrink-0"
                      aria-hidden="true"
                    />
                    <span className="font-medium">{label}</span>
                  </span>
                  <span className="text-xs text-ink-subtle tabular-nums">
                    -- mg/dl
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <Link
            to="/readings"
            className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Readings (M4.2)</span>
          </Link>
        </section>
      </div>

      {/* Bottom grid: Quick reports + Botanical Health note */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section
          aria-label="Quick reports"
          className="xl:col-span-8 rounded-2xl border border-border bg-surface p-5 sm:p-6"
        >
          <div className="flex items-start gap-2.5">
            <BarChart3 className="h-5 w-5 text-brand mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-ink">Quick reports</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                View your glucose data for different periods.
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
            {QUICK_REPORTS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.title}
                  to="/reports"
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
    </div>
  );
}
