import { useOutletContext } from "react-router-dom";
import type { PublicUser } from "../../features/auth/auth.types";

export interface AuthenticatedShellContext {
  readonly user: PublicUser;
  readonly todayIst: string;
  readonly selectedDate: string;
  readonly setSelectedDate: (date: string) => void;
}

export function useAuthenticatedShell(): AuthenticatedShellContext {
  return useOutletContext<AuthenticatedShellContext>();
}
