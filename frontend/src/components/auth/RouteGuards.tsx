import { Fragment } from "react";
import { Navigate, Outlet, useLocation, type Location } from "react-router-dom";

import { Forbidden } from "../../pages/Forbidden";
import { useAuthStore } from "../../stores/authStore";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";
import styles from "./RouteGuards.module.css";

function CheckingSession() {
  return (
    <div className={styles.centered}>
      <Spinner size="lg" label="Checking your session" />
    </div>
  );
}

/** Pages for signed-in users. This is for navigation only: the API enforces the real access rules. */
export function RequireAuth() {
  const status = useAuthStore((s) => s.status);
  const userId = useAuthStore((s) => s.user?.id);
  const signedOut = useAuthStore((s) => s.signedOut);
  const restore = useAuthStore((s) => s.restore);
  const location = useLocation();

  if (status === "loading") return <CheckingSession />;
  if (status === "unavailable") {
    return (
      <div role="alert">
        <h1>We couldn't check your session</h1>
        <p>The server didn't respond. Check your connection and try again.</p>
        <Button onClick={() => void restore()}>Try again</Button>
      </div>
    );
  }
  if (status === "anonymous") {
    return <Navigate to="/login" replace state={signedOut ? null : { from: location }} />;
  }
  // Remount pages if the account changes, so one user's data never lingers for another.
  return (
    <Fragment key={userId}>
      <Outlet />
    </Fragment>
  );
}

/**
 * Pages for admins. Nest it inside RequireAuth. Like that guard it only decides what to show: the
 * API checks the role on every request.
 */
export function RequireAdmin() {
  const isAdmin = useAuthStore((s) => s.user?.is_staff === true);
  return isAdmin ? <Outlet /> : <Forbidden />;
}

/** Login and sign-up: signed-in users are sent on to where they were heading. */
export function GuestOnly() {
  const status = useAuthStore((s) => s.status);
  const { state } = useLocation();

  if (status === "loading") return <CheckingSession />;
  if (status === "authenticated") {
    const from = (state as { from?: Location } | null)?.from;
    const to = from ? `${from.pathname}${from.search}${from.hash}` : "/account";
    return <Navigate to={to} replace />;
  }
  return <Outlet />;
}
