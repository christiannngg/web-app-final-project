import { useCallback, useState } from "react";

import {
  getErrorMessage,
  moderationApi,
  type ReportDetail,
  type ReportRow,
} from "../../api";
import { statusText } from "../../lib/reports";
import { useLoad } from "../../lib/useLoad";
import { toast } from "../../stores/toastStore";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { Skeleton } from "../ui/Skeleton";
import { TextAreaField } from "../ui/TextAreaField";
import styles from "./Moderation.module.css";

type Action = "dismiss" | "unpublish" | null;

/** One report in full, with the admin's three choices. The API checks the role on each of them. */
export function ReportPanel({
  id,
  onResolved,
  onClose,
}: {
  id: number;
  onResolved: (row: ReportRow) => void;
  onClose: () => void;
}) {
  const fetcher = useCallback((signal: AbortSignal) => moderationApi.report(id, signal), [id]);
  const { state, retry } = useLoad(fetcher);
  const [action, setAction] = useState<Action>(null);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<ReportRow>, done: string) {
    setBusy(true);
    setProblem(null);
    try {
      const row = await work();
      toast.success(done);
      setAction(null);
      onResolved(row);
    } catch (error) {
      setProblem(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (state === null) return <Skeleton lines={5} label="Loading the report" />;
  if ("error" in state) {
    return (
      <div role="alert">
        <p>{state.error}</p>
        <Button onClick={retry}>Try again</Button>{" "}
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }
  const report: ReportDetail = state.data;
  const open = report.status === "open";

  return (
    <section className={styles.panel} aria-labelledby="report-heading">
      <h2 id="report-heading">Report on “{report.deck.title}”</h2>
      <dl className={styles.meta}>
        <dt>Status</dt>
        <dd className={styles.badge}>{statusText(report.status)}</dd>
        <dt>Reason</dt>
        <dd>{report.reason_label}</dd>
        <dt>Details</dt>
        <dd>{report.details || "None given"}</dd>
        <dt>Reported by</dt>
        <dd>{report.reporter}</dd>
        <dt>Deck owner</dt>
        <dd>{report.deck.owner}</dd>
        <dt>Deck now</dt>
        <dd>
          {report.deck.is_public ? "Public" : "Not public"}
          {report.deck.sharing_locked ? ", sharing locked" : ""}
        </dd>
        {open && report.other_open_reports > 0 && (
          <>
            <dt>Other reports</dt>
            <dd>{report.other_open_reports} more open on this deck</dd>
          </>
        )}
        {!open && (
          <>
            <dt>Decided by</dt>
            <dd>{report.resolved_by ?? "Unknown"}</dd>
            <dt>Note</dt>
            <dd>{report.resolution_note || "None"}</dd>
          </>
        )}
      </dl>

      <h3>Cards ({report.deck.card_count ?? report.cards.length})</h3>
      <ol className={styles.cards} aria-label="Cards in the reported deck">
        {report.cards.map((card, i) => (
          <li key={i}>
            {card.front} → {card.back}
          </li>
        ))}
      </ol>

      {problem && !action && <p role="alert">{problem}</p>}
      <div className={styles.actions}>
        {open && (
          <>
            <Button variant="secondary" onClick={() => setAction("dismiss")}>
              Dismiss report
            </Button>
            <Button variant="danger" onClick={() => setAction("unpublish")}>
              Unpublish deck
            </Button>
          </>
        )}
        {report.deck.sharing_locked && (
          <Button
            variant="secondary"
            loading={busy}
            onClick={() =>
              void run(() => moderationApi.restore(report.id), "The owner can share the deck again.")
            }
          >
            Allow sharing again
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>

      {action && (
        <Modal
          title={action === "dismiss" ? "Dismiss this report?" : "Unpublish this deck?"}
          onClose={() => !busy && setAction(null)}
          busy={busy}
        >
          <p>
            {action === "dismiss"
              ? "The deck stays public. The owner isn't told."
              : "The public link stops working at once and the owner can't share the deck again until you allow it. They get your note by email and in the app."}
          </p>
          <TextAreaField
            label={action === "dismiss" ? "Note (optional)" : "Note for the deck's owner"}
            hint={action === "unpublish" ? "Required. Explain what was wrong." : undefined}
            value={note}
            maxLength={500}
            data-autofocus
            onChange={(e) => setNote(e.target.value)}
          />
          {problem && <p role="alert">{problem}</p>}
          <p>
            <Button
              variant={action === "unpublish" ? "danger" : "primary"}
              loading={busy}
              onClick={() =>
                void run(
                  () =>
                    action === "dismiss"
                      ? moderationApi.dismiss(report.id, note.trim())
                      : moderationApi.unpublish(report.id, note.trim()),
                  action === "dismiss" ? "Report dismissed." : "Deck unpublished. The owner was told.",
                )
              }
            >
              {action === "dismiss" ? "Dismiss" : "Unpublish"}
            </Button>{" "}
            <Button variant="secondary" onClick={() => setAction(null)} disabled={busy}>
              Cancel
            </Button>
          </p>
        </Modal>
      )}
    </section>
  );
}
