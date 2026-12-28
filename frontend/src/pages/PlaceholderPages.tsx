import { Link, useSearchParams } from "react-router-dom";
import { BarChart3 } from "lucide-react";
import { formatCalendarDate, isValidCalendarDate } from "../lib/date/ist";

const REPORT_TYPE_LABELS: Record<string, string> = {
  daily: "Daily report",
  "month-to-date": "Month-to-date report",
  "previous-month": "Previous-month report",
};

export function ReportsPlaceholderPage() {
  const [searchParams] = useSearchParams();
  const reportType = searchParams.get("type");
  const selectedDate = searchParams.get("date");

  const typeLabel = reportType ? REPORT_TYPE_LABELS[reportType] : undefined;
  const dateLabel =
    selectedDate && isValidCalendarDate(selectedDate)
      ? formatCalendarDate(selectedDate, "medium")
      : undefined;

  return (
    <section className="rounded-2xl border border-border bg-surface p-6 sm:p-8 max-w-2xl">
      <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-pastel-blue text-[#2b6cb0]">
        <BarChart3 className="h-5 w-5" aria-hidden="true" />
      </div>
      <h2 className="mt-4 font-heading text-xl font-semibold text-ink">
        Glucose Reports (Scheduled for M4.3)
      </h2>
      <p className="mt-2 text-sm text-ink-muted leading-relaxed">
        This route is reserved for daily, month-to-date, and previous-month
        reports computed from your saved readings. No report statistics are
        fabricated prior to M4.3.
      </p>

      {typeLabel || dateLabel ? (
        <div className="mt-4 rounded-xl border border-border bg-canvas px-4 py-3 text-sm text-ink">
          <span className="font-medium">Selected navigation target: </span>
          <span>
            {[typeLabel, dateLabel ? `for ${dateLabel}` : null]
              .filter(Boolean)
              .join(" ")}
          </span>
        </div>
      ) : null}

      <div className="mt-5">
        <Link
          to={
            selectedDate && isValidCalendarDate(selectedDate)
              ? `/?date=${encodeURIComponent(selectedDate)}`
              : "/"
          }
          className="inline-flex h-10 items-center justify-center rounded-xl border border-border-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted transition-colors"
        >
          Back to Overview
        </Link>
      </div>
    </section>
  );
}
