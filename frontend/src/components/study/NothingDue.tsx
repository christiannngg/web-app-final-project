import { Link } from "react-router-dom";

import type { StudyQueue } from "../../api";
import { comeBackText } from "../../lib/studyTime";
import styles from "./Study.module.css";

interface NothingDueProps {
  queue: StudyQueue;
  deckId: number | null;
  deckTitle: string | null;
}

/** What to show when the queue is empty: and why, and when to come back. */
export function NothingDue({ queue, deckId, deckTitle }: NothingDueProps) {
  const { counts, next_due_at: nextDue, timezone } = queue;
  const target = deckTitle ? `“${deckTitle}”` : "your decks";

  if (counts.total_cards === 0) {
    return (
      <section className={styles.centered} aria-label="Nothing to study">
        <h1>No cards to study yet</h1>
        <p>{deckTitle ? `${target} has` : "You have"} no cards yet. Add some, then come back.</p>
        <p>
          <Link to={deckId === null ? "/decks" : `/decks/${deckId}`}>
            {deckId === null ? "Go to your decks" : "Add cards to this deck"}
          </Link>
        </p>
      </section>
    );
  }

  const capReached = counts.new_introduced_today >= counts.new_per_day;
  return (
    <section className={styles.centered} aria-label="Nothing due">
      <h1>Nothing due</h1>
      <p>
        You're all caught up with {target}.
        {nextDue && <> Come back {comeBackText(nextDue, timezone)}.</>}
      </p>
      {capReached && (
        <p className={styles.counter}>
          You've started today's {counts.new_per_day} new cards. More unlock tomorrow.
        </p>
      )}
      <p>
        <Link to={deckId === null ? "/decks" : `/decks/${deckId}`}>
          {deckId === null ? "Back to your decks" : "Back to the deck"}
        </Link>
      </p>
    </section>
  );
}
