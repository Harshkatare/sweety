import { AlertCircle, Info } from "lucide-react";

export interface AlertProps {
  readonly variant?: "error" | "info";
  readonly title?: string;
  readonly message: string;
  readonly code?: string | undefined;
  readonly requestId?: string | undefined;
  readonly className?: string;
}

export function Alert({
  variant = "error",
  title,
  message,
  code,
  requestId,
  className = "",
}: AlertProps) {
  const isError = variant === "error";

  return (
    <div
      role={isError ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 text-sm ${
        isError
          ? "border-danger-border bg-danger-soft text-danger"
          : "border-border bg-pastel-green text-brand-ink"
      } ${className}`}
    >
      <div className="flex items-start gap-2.5">
        {isError ? (
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          {title ? <p className="font-semibold">{title}</p> : null}
          <p className="leading-relaxed">{message}</p>
          {code || requestId ? (
            <p className="text-xs opacity-80 font-mono">
              {[code, requestId ? `Ref: ${requestId}` : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
