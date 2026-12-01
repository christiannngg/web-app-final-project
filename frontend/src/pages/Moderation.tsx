import { moderationApi } from "../api";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";
import styles from "./Account.module.css";

export function Moderation() {
  useDocumentTitle("Moderation");
  const { state, retry } = useLoad(moderationApi.summary);

  return (
    <>
      <h1>Moderation</h1>
      {state === null && <Skeleton lines={2} label="Loading account totals" />}
      {state && "error" in state && (
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
      {state && "data" in state && (
        <>
          <p>Nothing to review yet. Reported decks will appear here once decks can be shared.</p>
          <dl className={styles.details}>
            <dt>Active accounts</dt>
            <dd>{state.data.users}</dd>
            <dt>Administrators</dt>
            <dd>{state.data.admins}</dd>
          </dl>
        </>
      )}
    </>
  );
}
