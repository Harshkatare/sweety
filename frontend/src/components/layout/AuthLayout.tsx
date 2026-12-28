import type { ReactNode } from "react";
import { BrandLogo } from "../brand/BrandLogo";
import { SidebarLandscape } from "../brand/BotanicalArt";

export interface AuthLayoutProps {
  readonly title: string;
  readonly subtitle: string;
  readonly children: ReactNode;
  readonly footer: ReactNode;
}

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: AuthLayoutProps) {
  return (
    <div className="min-h-screen bg-canvas flex flex-col lg:flex-row">
      {/* Left botanical brand panel on desktop */}
      <aside className="hidden lg:flex lg:w-[42%] lg:max-w-lg flex-col justify-between bg-sidebar border-r border-border relative overflow-hidden">
        <div className="p-10">
          <BrandLogo size="lg" />
          <div className="mt-12 max-w-sm space-y-3">
            <h2 className="font-heading text-2xl font-semibold text-ink leading-snug">
              A calm daily diary for your blood glucose readings.
            </h2>
            <p className="text-sm text-ink-muted leading-relaxed">
              Log fasting and post-meal measurements across four daily slots and
              review accurate daily, month-to-date, and monthly summaries.
            </p>
          </div>
        </div>

        <SidebarLandscape className="w-full h-auto" />
      </aside>

      {/* Main form column */}
      <main className="flex-1 flex flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden flex justify-center">
            <BrandLogo />
          </div>

          <div className="rounded-3xl border border-border bg-surface p-6 sm:p-8 shadow-xs">
            <div className="mb-6">
              <h1 className="font-heading text-2xl font-semibold text-ink">
                {title}
              </h1>
              <p className="mt-1.5 text-sm text-ink-muted">{subtitle}</p>
            </div>

            {children}
          </div>

          <div className="text-center text-sm text-ink-muted">{footer}</div>
        </div>
      </main>
    </div>
  );
}
