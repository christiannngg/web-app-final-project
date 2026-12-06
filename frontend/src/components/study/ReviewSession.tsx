import { useCallback, useEffect, useReducer } from "react";

import type { StudyCard } from "../../api";
import {
  RATINGS,
  isComplete,
  newAnswerId,
  ratingForKey,
  sessionReducer,
  startSession,
} from "../../lib/studySession";
import { useRatingSender } from "../../lib/useRatingSender";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";
import { FlipCard } from "./FlipCard";
import { SessionComplete } from "./SessionComplete";
import styles from "./Study.module.css";

interface ReviewSessionProps {
  cards: StudyCard[];
  /** The deck being studied, or null for every deck */
  deckTitle: string | null;
  deckId: number | null;
}

/** Whether a key press is meant for a form control or link rather than for the session. */
const isInteractive = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest("input, textarea, select, a, [contenteditable]");

export function ReviewSession({ cards, deckTitle, deckId }: ReviewSessionProps) {
  const [session, dispatch] = useReducer(sessionReducer, cards, startSession);
  const sender = useRatingSender();
  const current = session.queue[0];

  const { send } = sender;
  const flipped = session.flipped;
  const rate = useCallback(
    (quality: number) => {
      if (!current || !flipped) return; // an answer only counts once the answer has been seen
      send({ card: current.id, quality, client_id: newAnswerId() });
      dispatch({ type: "rate", quality });
    },
    [current, flipped, send],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isInteractive(event.target)) return;

      if (event.key === " ") {
        // A focused button already turns the card itself when Space is pressed on it.
        if (event.target instanceof HTMLElement && event.target.closest("button")) return;
        event.preventDefault(); // otherwise Space scrolls the page
        dispatch({ type: "flip" });
        return;
      }
      const rating = ratingForKey(event.key);
      if (rating && flipped) {
        event.preventDefault();
        rate(rating.quality);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flipped, rate]);

  if (isComplete(session)) {
    return (
      <SessionComplete
        answers={session.answers}
        passes={session.passes}
        cardsStudied={session.total}
        deckId={deckId}
        saving={sender.pending > 0}
        failure={sender.failure}
        onRetry={sender.retry}
      />
    );
  }

  const position = Math.min(session.finished + 1, session.total);
  return (
    <section className={styles.session} aria-label="Study session">
      <div className={styles.top}>
        <h1>{deckTitle ?? "Study"}</h1>
        <p className={styles.counter}>
          Card {position} of {session.total}
        </p>
      </div>
      <div
        className={styles.progress}
        role="progressbar"
        aria-label="Cards finished this session"
        aria-valuemin={0}
        aria-valuemax={session.total}
        aria-valuenow={session.finished}
        aria-valuetext={`${session.finished} of ${session.total} cards finished`}
      >
        <div
          className={styles.progressFill}
          style={{ width: `${(session.finished / session.total) * 100}%` }}
        />
      </div>

      <FlipCard
        key={current.id}
        card={current}
        flipped={session.flipped}
        onFlip={() => dispatch({ type: "flip" })}
      />

      {sender.failure && (
        <div className={styles.problem} role="alert">
          <p>
            {sender.pending === 1
              ? "1 answer isn't saved yet."
              : `${sender.pending} answers aren't saved yet.`}{" "}
            {sender.failure}
          </p>
          <Button variant="secondary" onClick={() => void sender.retry()}>
            Try saving again
          </Button>
        </div>
      )}

      {session.flipped ? (
        <>
          <div className={styles.ratings} role="group" aria-label="How well did you know it?">
            {RATINGS.map((rating) => (
              <Button
                key={rating.key}
                variant={
                  rating.label === "Again"
                    ? "danger"
                    : rating.label === "Good"
                      ? "primary"
                      : "secondary"
                }
                onClick={() => rate(rating.quality)}
                aria-label={`${rating.label}: ${rating.meaning} (key ${rating.key})`}
              >
                <kbd>{rating.key}</kbd> {rating.label}
              </Button>
            ))}
          </div>
          <p className={styles.keyHint}>
            Press 1 to 4 to rate. A card you rate Again comes back before the session ends.
          </p>
        </>
      ) : (
        <div className={styles.controls}>
          <Button onClick={() => dispatch({ type: "flip" })}>Show answer</Button>
          <p className={styles.keyHint}>
            Press <kbd>Space</kbd> to show the answer.
          </p>
        </div>
      )}

      {sender.pending > 0 && !sender.failure && (
        <p className={styles.keyHint}>
          <Spinner size="sm" label="Saving your answers" /> Saving…
        </p>
      )}
    </section>
  );
}
