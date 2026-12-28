import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { isApiError, isNetworkError } from "../../lib/api/errors";

interface LocationState {
  readonly from?: { readonly pathname?: string };
}

/**
 * Resolves a safe in-app redirect path after authentication, avoiding auth route loops.
 */
export function getSafePostAuthPath(state: unknown): string {
  const fromPath = (state as LocationState | null)?.from?.pathname;
  if (
    typeof fromPath === "string" &&
    fromPath.startsWith("/") &&
    fromPath !== "/login" &&
    fromPath !== "/register"
  ) {
    return fromPath;
  }
  return "/";
}

export interface FormErrorBanner {
  readonly message: string;
  readonly code?: string;
  readonly requestId?: string;
}

/**
 * Maps API field errors onto React Hook Form fields and returns any form-level banner error.
 */
export function applyAuthSubmissionError<TFieldValues extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<TFieldValues>,
  allowedFields: readonly Path<TFieldValues>[]
): FormErrorBanner | null {
  if (isNetworkError(error)) {
    return {
      message: error.message,
      code: "NETWORK_ERROR",
    };
  }

  if (isApiError(error)) {
    if (
      error.field &&
      allowedFields.includes(error.field as Path<TFieldValues>)
    ) {
      setError(error.field as Path<TFieldValues>, {
        type: "server",
        message: error.message,
      });
      return null;
    }

    return {
      message: error.message,
      code: error.code,
      ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
    };
  }

  return {
    message: "An unexpected error occurred. Please try again.",
  };
}
