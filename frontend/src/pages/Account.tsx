import { useCallback, useEffect, useState } from "react";

import { authApi, getErrorMessage, type User } from "../api";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import styles from "./Account.module.css";

type Load = { user: User } | { error: string } | null;

export function Account() {
  useDocumentTitle("Account");
  const [load, setLoad] = useState<Load>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    authApi
      .me(controller.signal)
      .then((user) => setLoad({ user }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({ error: getErrorMessage(err) });
      });
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setLoad(null);
    setAttempt((n) => n + 1);
  }, []);

  return (
    <>
      <h1>Your account</h1>
      {load === null && <Skeleton lines={3} label="Loading your account" />}
      {load && "error" in load && (
        <div role="alert">
          <p>{load.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
      {load && "user" in load && (
        <dl className={styles.details}>
          <dt>Email</dt>
          <dd>{load.user.email}</dd>
          <dt>Account type</dt>
          <dd>{load.user.is_staff ? "Administrator" : "Standard"}</dd>
        </dl>
      )}
    </>
  );
}
