import { Loader2, RefreshCw } from "lucide-react";
import { BrandLogo } from "../components/brand/BrandLogo";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { isApiError, isNetworkError } from "../lib/api/errors";

export function SessionBootstrapScreen() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-screen bg-canvas flex flex-col items-center justify-center px-6"
    >
      <div className="flex flex-col items-center gap-5 text-center">
        <BrandLogo />
        <div className="flex items-center gap-2.5 text-sm text-ink-muted">
          <Loader2
            className="h-4 w-4 animate-spin text-brand"
            aria-hidden="true"
          />
          <span>Checking your session...</span>
        </div>
      </div>
    </div>
  );
}

export interface SessionErrorScreenProps {
  readonly error: unknown;
  readonly onRetry: () => void;
}

function describeBootstrapError(error: unknown): {
  message: string;
  code?: string;
  requestId?: string;
} {
  if (isNetworkError(error)) {
    return {
      message: error.message,
      code: "NETWORK_ERROR",
    };
  }
  if (isApiError(error)) {
    return {
      message: error.message,
      code: error.code,
      ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
    };
  }
  return {
    message: "Unable to verify your session right now. Please try again.",
  };
}

export function SessionErrorScreen({
  error,
  onRetry,
}: SessionErrorScreenProps) {
  const details = describeBootstrapError(error);

  return (
    <div className="min-h-screen bg-canvas flex flex-col items-center justify-center px-5">
      <div className="w-full max-w-md rounded-3xl border border-border bg-surface p-6 sm:p-8 shadow-xs space-y-5">
        <BrandLogo />
        <div className="space-y-2">
          <h1 className="font-heading text-xl font-semibold text-ink">
            Session check unavailable
          </h1>
          <p className="text-sm text-ink-muted leading-relaxed">
            We couldn&apos;t confirm whether you are signed in because the
            server could not be reached or returned an error.
          </p>
        </div>

        <Alert
          message={details.message}
          code={details.code}
          requestId={details.requestId}
        />

        <Button onClick={onRetry} className="w-full">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Retry</span>
        </Button>
      </div>
    </div>
  );
}
