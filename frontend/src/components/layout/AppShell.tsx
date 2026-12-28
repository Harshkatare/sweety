import { useCallback, useEffect, useRef, useState } from "react";
import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  BarChart3,
  Calendar,
  ChevronDown,
  Home,
  List,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import type { PublicUser } from "../../features/auth/auth.types";
import { useLogoutMutation } from "../../features/auth/useSession";
import { isApiError, isNetworkError } from "../../lib/api/errors";
import {
  formatCalendarDate,
  getGreetingForIst,
  getTodayIST,
  isValidCalendarDate,
} from "../../lib/date/ist";
import { BrandLogo } from "../brand/BrandLogo";
import { SidebarLandscape } from "../brand/BotanicalArt";
import { Alert } from "../ui/Alert";
import type { AuthenticatedShellContext } from "./ShellContext";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: Home, end: true },
  { to: "/readings", label: "Readings", icon: List, end: false },
  { to: "/reports", label: "Reports", icon: BarChart3, end: false },
] as const;

function getHeaderCopy(
  pathname: string,
  firstName: string,
  selectedDate: string,
  todayIst: string
) {
  if (pathname.startsWith("/readings")) {
    return {
      title: "Readings",
      subtitle: "Record and review your blood glucose readings by date and slot.",
    };
  }
  if (pathname.startsWith("/reports")) {
    return {
      title: "Reports",
      subtitle: "Daily, month-to-date, and previous-month glucose summaries.",
    };
  }
  return {
    title: `${getGreetingForIst()}, ${firstName}`,
    subtitle:
      selectedDate === todayIst
        ? "Here's your glucose overview for today."
        : `Glucose overview for ${formatCalendarDate(selectedDate, "pill")}.`,
  };
}

function getErrorMessage(error: unknown): string {
  if (isNetworkError(error)) {
    return error.message;
  }
  if (isApiError(error)) {
    return error.message;
  }
  return "Unable to log out right now. Please try again.";
}

export interface AppShellProps {
  readonly user: PublicUser;
}

export function AppShell({ user }: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const logoutMutation = useLogoutMutation();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const todayIst = getTodayIST();
  const rawDateParam = searchParams.get("date");
  const selectedDate =
    rawDateParam &&
    isValidCalendarDate(rawDateParam) &&
    rawDateParam <= todayIst
      ? rawDateParam
      : todayIst;

  const setSelectedDate = useCallback(
    (nextDate: string) => {
      if (!isValidCalendarDate(nextDate) || nextDate > todayIst) {
        return;
      }
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextDate === todayIst) {
            next.delete("date");
          } else {
            next.set("date", nextDate);
          }
          return next;
        },
        { replace: true }
      );
    },
    [todayIst, setSearchParams]
  );

  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  const initial = firstName.charAt(0).toUpperCase() || "U";
  const isOverview = location.pathname === "/";
  const headerCopy = getHeaderCopy(
    location.pathname,
    firstName,
    selectedDate,
    todayIst
  );

  useEffect(() => {
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileMenuOpen && !mobileMenuOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setProfileMenuOpen(false);
        setMobileMenuOpen(false);
      }
    }

    function handlePointerDown(event: MouseEvent) {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [profileMenuOpen, mobileMenuOpen]);

  async function handleLogout() {
    if (logoutMutation.isPending) {
      return;
    }

    try {
      await logoutMutation.mutateAsync();
      setProfileMenuOpen(false);
      setMobileMenuOpen(false);
      navigate("/login", { replace: true });
    } catch {
      // Error state is rendered via logoutMutation.isError without clearing session.
    }
  }

  const navLinks = (
    <nav aria-label="Primary" className="space-y-1.5">
      {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm transition-colors ${
              isActive
                ? "bg-brand-soft text-brand-ink font-semibold"
                : "text-ink font-medium hover:bg-brand-soft/45"
            }`
          }
        >
          <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );

  const outletContext: AuthenticatedShellContext = {
    user,
    todayIst,
    selectedDate,
    setSelectedDate,
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col bg-sidebar border-r border-border relative overflow-hidden">
        <div className="px-6 pt-7 pb-6">
          <BrandLogo />
        </div>
        <div className="px-4 flex-1 relative z-10">{navLinks}</div>
        <div className="mt-auto pt-4">
          <SidebarLandscape className="w-full h-auto" />
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="lg:hidden flex items-center justify-between px-4 py-3 bg-sidebar border-b border-border sticky top-0 z-30">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-drawer"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink hover:bg-brand-soft/50 focus-visible:outline-2 focus-visible:outline-brand cursor-pointer"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
          <BrandLogo showTagline={false} />
        </div>

        <button
          type="button"
          onClick={handleLogout}
          disabled={logoutMutation.isPending}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-60 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{logoutMutation.isPending ? "Logging out..." : "Log out"}</span>
        </button>
      </header>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen ? (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-ink/25 backdrop-blur-[1px]"
          />
          <aside
            id="mobile-nav-drawer"
            aria-label="Mobile navigation"
            className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-sidebar border-r border-border shadow-xl overflow-hidden"
          >
            <div className="flex items-start justify-between px-5 pt-5 pb-4">
              <BrandLogo />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-brand-soft/50 hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="px-3.5 flex-1">{navLinks}</div>

            <div className="px-4 py-3 border-t border-border bg-surface/75 relative z-10">
              <div className="flex items-center gap-2.5 mb-3">
                <span className="h-8 w-8 rounded-full bg-brand-soft text-brand-ink text-xs font-semibold flex items-center justify-center shrink-0">
                  {initial}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink truncate">
                    {user.name}
                  </p>
                  <p className="text-xs text-ink-muted truncate">
                    {user.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={logoutMutation.isPending}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm font-medium text-ink hover:bg-surface-muted disabled:opacity-60 cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>
                  {logoutMutation.isPending ? "Logging out..." : "Log out"}
                </span>
              </button>
            </div>

            <SidebarLandscape className="w-full h-32" />
          </aside>
        </div>
      ) : null}

      {/* Main workspace column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="px-5 sm:px-8 pt-6 pb-4 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-heading text-2xl sm:text-[1.85rem] font-semibold text-ink leading-tight">
              {headerCopy.title}
            </h1>
            <p className="mt-1 text-sm text-ink-muted">{headerCopy.subtitle}</p>
          </div>

          <div className="flex items-center gap-3">
            {isOverview ? (
              <div className="relative inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 text-xs sm:text-sm font-medium text-ink shadow-2xs focus-within:border-brand focus-within:outline-2 focus-within:outline-brand/30 hover:bg-surface-muted/40 transition-colors">
                <Calendar
                  className="h-4 w-4 text-ink-muted shrink-0"
                  aria-hidden="true"
                />
                <span>{formatCalendarDate(selectedDate, "pill")}</span>
                <ChevronDown
                  className="h-3.5 w-3.5 text-ink-muted shrink-0"
                  aria-hidden="true"
                />
                <input
                  type="date"
                  aria-label="Select dashboard date"
                  max={todayIst}
                  value={selectedDate}
                  onClick={(event) => {
                    try {
                      event.currentTarget.showPicker?.();
                    } catch {
                      // Ignore browsers that block programmatic picker outside gesture.
                    }
                  }}
                  onChange={(event) => {
                    if (event.target.value) {
                      setSelectedDate(event.target.value);
                    }
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </div>
            ) : (
              <div
                className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3.5 py-2 text-xs sm:text-sm font-medium text-ink shadow-2xs"
                title="Current calendar date in Asia/Kolkata (IST)"
              >
                <Calendar
                  className="h-4 w-4 text-ink-muted"
                  aria-hidden="true"
                />
                <span>{formatCalendarDate(todayIst, "pill")}</span>
              </div>
            )}

            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((open) => !open)}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                className="inline-flex items-center gap-2 rounded-full border border-transparent hover:border-border hover:bg-surface py-1 pl-1 pr-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-brand cursor-pointer"
              >
                <span className="h-9 w-9 rounded-full bg-brand-soft text-brand-ink text-sm font-semibold flex items-center justify-center">
                  {initial}
                </span>
                <span className="hidden sm:inline text-sm font-medium text-ink max-w-[10rem] truncate">
                  {firstName}
                </span>
                <ChevronDown
                  className="h-4 w-4 text-ink-muted"
                  aria-hidden="true"
                />
              </button>

              {profileMenuOpen ? (
                <div
                  role="menu"
                  aria-label="Account menu"
                  className="absolute right-0 mt-2 w-60 rounded-2xl border border-border bg-surface p-2 shadow-lg z-30"
                >
                  <div className="px-3 py-2 border-b border-border">
                    <p className="text-sm font-semibold text-ink truncate">
                      {user.name}
                    </p>
                    <p className="text-xs text-ink-muted truncate">
                      {user.email}
                    </p>
                  </div>
                  <div className="pt-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      disabled={logoutMutation.isPending}
                      className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-ink hover:bg-surface-muted disabled:opacity-60 cursor-pointer"
                    >
                      <LogOut
                        className="h-4 w-4 text-ink-muted"
                        aria-hidden="true"
                      />
                      <span>
                        {logoutMutation.isPending ? "Logging out..." : "Log out"}
                      </span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {logoutMutation.isError ? (
          <div className="px-5 sm:px-8 pb-3">
            <Alert
              title="Logout failed"
              message={getErrorMessage(logoutMutation.error)}
            />
          </div>
        ) : null}

        <main className="flex-1 px-5 sm:px-8 pb-8">
          <Outlet context={outletContext} />
        </main>
      </div>
    </div>
  );
}
