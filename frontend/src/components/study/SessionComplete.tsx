import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { studyApi, type StudyQueue } from "../../api";
import { comeBackText } from "../../lib/studyTime";
import { Button } from "../ui/Button";
import { Skeleton } from "../ui/Skeleton";
import { Spinner } from "../ui/Spinner";
import styles from "./Study.module.css";

interface SessionCompleteProps {
  answers: number;
  passes: number;
  cardsStudied: number;
  deckId: number | null;
  /** Answers still on their way to the server */
  saving: boolean;
  failure: string | null;
  onRetry: () => void | Promise<void>;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function SessionComplete(props: SessionCompleteProps) {
  const { answers, passes, cardsStudied, deckId, saving, failure, onRetry } = props;
  const [next, setNext] = useState<StudyQueue | null | "failed">(null);
  const [attempt, setAttempt] = useState(0);

  // What is left to study is only known once every answer is saved: the server schedules by them.
  useEffect(() => {
    if (saving) return;
    const controller = new AbortController();
    studyApi
      .due(deckId === null ? {} : { deck: deckId }, controller.signal)
      .then(setNext)
      .catch(() => {
        if (!controller.signal.aborted) setNext("failed");
      });
    return () => controller.abort();
  }, [saving, deckId, attempt]);

  const studyMore = useCallback(() => {
    // The page re-reads the queue itself; a full navigation keeps this component simple.
    window.location.assign(deckId === null ? "/study" : `/decks/${deckId}/study`);
  }, [deckId]);

  const accuracy = answers === 0 ? 0 : Math.round((passes / answers) * 100);

  return (
    <section className={styles.centered} aria-label="Session complete">
      <h1>Session complete</h1>
      <p>
        You went through {plural(cardsStudied, "card", "cards")}
        {answers !== cardsStudied && <> in {plural(answers, "answer", "answers")}</>}.
      </p>
      <ul className={styles.stats} aria-label="Results">
        <li>
          <strong>{answers}</strong> answered
        </li>
        <li>
          <strong>{accuracy}%</strong> remembered
        </li>
      </ul>

      {saving && !failure && (
        <p>
          <Spinner size="sm" label="Saving your answers" /> Saving your last answers…
        </p>
      )}
      {saving && failure && (
        <div className={styles.problem} role="alert">
          <p>Your last answers aren't saved yet. {failure}</p>
          <Button variant="secondary" onClick={() => void onRetry()}>
            Try saving again
          </Button>
        </div>
      )}

      {!saving && next === null && <Skeleton lines={2} label="Checking what is next" />}
      {!saving && next === "failed" && (
        <p>
          We couldn't check what is next.{" "}
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </p>
      )}
      {!saving && next && next !== "failed" && (
        <>
          {next.cards.length > 0 ? (
            <>
              <p>
                {plural(next.counts.due, "card is", "cards are")} still due
                {next.counts.new > 0 && <> and {next.counts.new} new to start</>}.
              </p>
              <Button onClick={studyMore}>Study more</Button>
            </>
          ) : next.next_due_at ? (
            <p>
              Nothing else is due. Come back {comeBackText(next.next_due_at, next.timezone)}.
            </p>
          ) : (
            <p>Nothing else is due.</p>
          )}
        </>
      )}
      <p>
        <Link to={deckId === null ? "/decks" : `/decks/${deckId}`}>
          {deckId === null ? "Back to your decks" : "Back to the deck"}
        </Link>
      </p>
    </section>
  );
}
