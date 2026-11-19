import { useState } from "react";

import { api, getErrorMessage } from "../api";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { Spinner } from "../components/ui/Spinner";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { toast } from "../stores/toastStore";
import styles from "./FeedbackDemo.module.css";

interface Health {
  status: string;
  database: string;
}

/** Sprint 0 demo page: proves toasts, spinners, skeletons, the error boundary and the API client. */
export function FeedbackDemo() {
  useDocumentTitle("Feedback demo");
  const [busy, setBusy] = useState<string | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [crash, setCrash] = useState(false);

  if (crash) throw new Error("Demo crash triggered on purpose");

  async function call(label: string, path: string) {
    setBusy(label);
    try {
      const data = await api.get<Health>(path);
      toast.success(`API says: ${data.status} (database ${data.database})`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <h1>Feedback demo</h1>
      <p>Every action in the app gives visible feedback. Try each one.</p>

      <section aria-labelledby="toasts-h" className={styles.section}>
        <h2 id="toasts-h">Toasts</h2>
        <div className={styles.row}>
          <Button onClick={() => toast.success("Saved successfully.")}>Success toast</Button>
          <Button variant="secondary" onClick={() => toast.info("Here's something to know.")}>
            Info toast
          </Button>
          <Button variant="danger" onClick={() => toast.error("That didn't work. Please try again.")}>
            Error toast
          </Button>
        </div>
      </section>

      <section aria-labelledby="spin-h" className={styles.section}>
        <h2 id="spin-h">Spinner and loading</h2>
        <div className={styles.row}>
          <Button
            loading={busy === "health"}
            onClick={() => call("health", "/health/")}
          >
            Call API health check
          </Button>
          <Button
            variant="secondary"
            loading={busy === "missing"}
            onClick={() => call("missing", "/does-not-exist/")}
          >
            Trigger a 404
          </Button>
          <Spinner label="Demo spinner" />
        </div>
      </section>

      <section aria-labelledby="skel-h" className={styles.section}>
        <h2 id="skel-h">Skeleton</h2>
        <Button variant="secondary" onClick={() => setShowSkeleton((s) => !s)}>
          {showSkeleton ? "Hide skeleton" : "Show skeleton"}
        </Button>
        {showSkeleton && (
          <div className={styles.skeleton}>
            <Skeleton lines={4} />
          </div>
        )}
      </section>

      <section aria-labelledby="eb-h" className={styles.section}>
        <h2 id="eb-h">Error boundary</h2>
        <p>This throws inside a component. The boundary shows a friendly fallback with a retry.</p>
        <Button variant="danger" onClick={() => setCrash(true)}>
          Crash this page
        </Button>
      </section>
    </>
  );
}
