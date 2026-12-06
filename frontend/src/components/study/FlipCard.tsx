import { useEffect, useRef, useState } from "react";

import type { StudyCard } from "../../api";
import { Button } from "../ui/Button";
import styles from "./Study.module.css";

interface FlipCardProps {
  card: StudyCard;
  flipped: boolean;
  onFlip: () => void;
}

/**
 * One card with a front and a back. The side that is turned away is hidden from screen readers
 * (and a status line announces whichever side just came into view). Text is shown as text, with
 * its line breaks, never as markup.
 */
export function FlipCard({ card, flipped, onFlip }: FlipCardProps) {
  const [hintShown, setHintShown] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Keep keyboard focus on the card when it changes, so the next key press and the screen reader
  // both start from the right place (the button that was used has just disappeared).
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [card.id, flipped]);

  return (
    <div className={styles.scene}>
      <div
        ref={ref}
        tabIndex={-1}
        className={`${styles.card} ${flipped ? styles.flipped : ""}`}
        onClick={onFlip}
        data-testid="flip-card"
        aria-label={`Card from ${card.deck_title}`}
      >
        <div className={styles.face} aria-hidden={flipped}>
          {card.is_new && <span className={styles.badge}>New</span>}
          <p className={styles.side}>Question</p>
          <p className={styles.text}>{card.front}</p>
          {card.hint && (
            <>
              {hintShown ? (
                <p className={styles.hint}>Hint: {card.hint}</p>
              ) : (
                <Button
                  variant="secondary"
                  disabled={flipped} // the front is turned away, so keep it out of the tab order
                  onClick={(event) => {
                    event.stopPropagation(); // reading the hint is not turning the card
                    setHintShown(true);
                  }}
                >
                  Show hint
                </Button>
              )}
            </>
          )}
        </div>
        <div className={`${styles.face} ${styles.back}`} aria-hidden={!flipped}>
          <p className={styles.side}>Answer</p>
          <p className={styles.text}>{card.back}</p>
        </div>
      </div>
      <p className="visually-hidden" role="status">
        {flipped ? `Answer: ${card.back}` : `Question: ${card.front}`}
      </p>
    </div>
  );
}
