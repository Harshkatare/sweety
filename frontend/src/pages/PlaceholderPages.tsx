import { Link } from "react-router-dom";
import { BarChart3, List } from "lucide-react";

export function ReadingsPlaceholderPage() {
  return (
    <section className="rounded-2xl border border-border bg-surface p-6 sm:p-8 max-w-2xl">
      <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-pastel-green text-brand">
        <List className="h-5 w-5" aria-hidden="true" />
      </div>
      <h2 className="mt-4 font-heading text-xl font-semibold text-ink">
        Readings Management (Scheduled for M4.2)
      </h2>
      <p className="mt-2 text-sm text-ink-muted leading-relaxed">
        This route is reserved for adding, viewing, editing, and deleting your
        glucose readings across the four daily measurement slots. No reading
        data is simulated in M4.1.
      </p>
      <div className="mt-5">
        <Link
          to="/"
          className="inline-flex h-10 items-center justify-center rounded-xl border border-border-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted transition-colors"
        >
          Back to Overview
        </Link>
      </div>
    </section>
  );
}

export function ReportsPlaceholderPage() {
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
        fabricated in M4.1.
      </p>
      <div className="mt-5">
        <Link
          to="/"
          className="inline-flex h-10 items-center justify-center rounded-xl border border-border-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted transition-colors"
        >
          Back to Overview
        </Link>
      </div>
    </section>
  );
}
