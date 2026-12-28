import { Navigate, Outlet, useLocation } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { getSafePostAuthPath } from "../features/auth/authErrorHandling";
import { useSession } from "../features/auth/useSession";
import { SessionBootstrapScreen, SessionErrorScreen } from "./SessionScreens";

export function ProtectedRoute() {
  const session = useSession();
  const location = useLocation();

  if (session.status === "pending") {
    return <SessionBootstrapScreen />;
  }

  if (session.status === "error") {
    return (
      <SessionErrorScreen error={session.error} onRetry={session.retry} />
    );
  }

  if (session.status === "unauthenticated") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <AppShell user={session.user} />;
}

export function GuestOnlyRoute() {
  const session = useSession();
  const location = useLocation();

  if (session.status === "pending") {
    return <SessionBootstrapScreen />;
  }

  if (session.status === "error") {
    return (
      <SessionErrorScreen error={session.error} onRetry={session.retry} />
    );
  }

  if (session.status === "authenticated") {
    return <Navigate to={getSafePostAuthPath(location.state)} replace />;
  }

  return <Outlet />;
}
