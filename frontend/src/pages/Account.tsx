import { authApi } from "../api";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";
import styles from "./Account.module.css";

export function Account() {
  useDocumentTitle("Account");
  const { state, retry } = useLoad(authApi.me);

  return (
    <>
      <h1>Your account</h1>
      {state === null && <Skeleton lines={3} label="Loading your account" />}
      {state && "error" in state && (
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
      {state && "data" in state && (
        <dl className={styles.details}>
          <dt>Email</dt>
          <dd>{state.data.email}</dd>
          <dt>Account type</dt>
          <dd>{state.data.is_staff ? "Administrator" : "Standard"}</dd>
        </dl>
      )}
    </>
  );
}
