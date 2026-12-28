export {
  applyFormSubmissionError as applyAuthSubmissionError,
  type FormErrorBanner,
} from "../../lib/forms/submissionError";

interface LocationTarget {
  readonly pathname?: string;
  readonly search?: string;
  readonly hash?: string;
}

interface LocationState {
  readonly from?: LocationTarget;
}

function isAuthRoutePath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "").toLowerCase();
  return normalized === "/login" || normalized === "/register";
}

/**
 * Resolves a safe in-app redirect target (pathname + search + hash),
 * rejecting external, protocol-relative, backslash, control-char, or auth-loop paths.
 */
export function getSafePostAuthPath(state: unknown): string {
  const from = (state as LocationState | null)?.from;
  const pathname = from?.pathname;

  if (
    typeof pathname !== "string" ||
    !pathname.startsWith("/") ||
    pathname.startsWith("//") ||
    pathname.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(pathname) ||
    isAuthRoutePath(pathname)
  ) {
    return "/";
  }

  const search =
    typeof from?.search === "string" &&
    (from.search === "" || from.search.startsWith("?"))
      ? from.search
      : "";
  const hash =
    typeof from?.hash === "string" &&
    (from.hash === "" || from.hash.startsWith("#"))
      ? from.hash
      : "";

  return `${pathname}${search}${hash}`;
}
