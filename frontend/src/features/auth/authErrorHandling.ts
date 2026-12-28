export {
  applyFormSubmissionError as applyAuthSubmissionError,
  type FormErrorBanner,
} from "../../lib/forms/submissionError";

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
