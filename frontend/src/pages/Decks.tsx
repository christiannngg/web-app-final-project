import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import { decksApi, type Deck } from "../api";
import { DeckFormModal } from "../components/decks/DeckFormModal";
import styles from "../components/decks/Decks.module.css";
import { DeleteDeckDialog } from "../components/decks/DeleteDeckDialog";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";

export function Decks() {
  useDocumentTitle("Decks");
  const { state, retry } = useLoad(decksApi.list);

  return (
    <>
      {state === null && (
        <>
          <h1>Your decks</h1>
          <Skeleton lines={4} label="Loading your decks" />
        </>
      )}
      {state && "error" in state && (
        <>
          <h1>Your decks</h1>
          <div role="alert">
            <p>{state.error}</p>
            <Button onClick={retry}>Try again</Button>
          </div>
        </>
      )}
      {state && "data" in state && <DeckList initial={state.data} />}
    </>
  );
}

function cardCount(n: number) {
  if (n === 0) return "No cards yet";
  return n === 1 ? "1 card" : `${n} cards`;
}

type Dialog = { kind: "create" } | { kind: "edit" | "delete"; deck: Deck } | null;

function DeckList({ initial }: { initial: Deck[] }) {
  const [decks, setDecks] = useState(initial);
  const [dialog, setDialog] = useState<Dialog>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = () => setDialog(null);
  const newDeck = () => setDialog({ kind: "create" });

  // The server lists the most recently changed first; a saved deck belongs at the top.
  const saved = (deck: Deck) => {
    setDecks((all) => [deck, ...all.filter((d) => d.id !== deck.id)]);
    close();
  };
  const deleted = (id: number) => {
    setDecks((all) => all.filter((d) => d.id !== id));
    close();
    // The button that opened the dialog is gone with its deck, so give focus somewhere sensible.
    requestAnimationFrame(() => heading.current?.focus());
  };

  return (
    <>
      <div className={styles.header}>
        <h1 ref={heading} tabIndex={-1}>
          Your decks
        </h1>
        {decks.length > 0 && <Button onClick={newDeck}>New deck</Button>}
      </div>

      {decks.length === 0 ? (
        <div className={styles.empty}>
          <p>You don't have any decks yet. A deck holds the flashcards for one topic.</p>
          <Button onClick={newDeck}>Create your first deck</Button>
        </div>
      ) : (
        <ul className={styles.grid} aria-label="Decks">
          {decks.map((deck) => (
            <li key={deck.id} className={styles.card}>
              <h2>
                <Link to={`/decks/${deck.id}`}>{deck.title}</Link>
              </h2>
              <p className={styles.description}>{deck.description}</p>
              <p className={styles.count}>{cardCount(deck.card_count)}</p>
              <div className={styles.actions}>
                <Button
                  variant="secondary"
                  aria-label={`Edit ${deck.title}`}
                  onClick={() => setDialog({ kind: "edit", deck })}
                >
                  Edit
                </Button>
                <Button
                  variant="secondary"
                  aria-label={`Delete ${deck.title}`}
                  onClick={() => setDialog({ kind: "delete", deck })}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {dialog?.kind === "create" && <DeckFormModal onSaved={saved} onClose={close} />}
      {dialog?.kind === "edit" && (
        <DeckFormModal deck={dialog.deck} onSaved={saved} onClose={close} />
      )}
      {dialog?.kind === "delete" && (
        <DeleteDeckDialog
          deck={dialog.deck}
          onDeleted={() => deleted(dialog.deck.id)}
          onClose={close}
        />
      )}
    </>
  );
}
