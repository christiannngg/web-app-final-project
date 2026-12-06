import { useCallback, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { decksApi, isApiError, type Deck } from "../api";
import { DeckFormModal } from "../components/decks/DeckFormModal";
import styles from "../components/decks/Decks.module.css";
import { DeleteDeckDialog } from "../components/decks/DeleteDeckDialog";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";
import { NotFound } from "./NotFound";

export function DeckDetail() {
  const { deckId = "" } = useParams();
  // Anything but a plain number can't be a deck, so don't ask the API.
  if (!/^\d{1,18}$/.test(deckId)) return <NotFound />;
  return <LoadDeck key={deckId} id={Number(deckId)} />;
}

function LoadDeck({ id }: { id: number }) {
  // "Not yours or not there" is an answer to show, not an error to retry.
  const fetcher = useCallback(
    async (signal: AbortSignal) => {
      try {
        return await decksApi.get(id, signal);
      } catch (err) {
        if (isApiError(err) && err.status === 404) return null;
        throw err;
      }
    },
    [id],
  );
  const { state, retry } = useLoad(fetcher);

  if (state && "data" in state) {
    return state.data ? <DeckView initial={state.data} /> : <NotFound />;
  }
  return (
    <>
      <h1>Deck</h1>
      {state === null ? (
        <Skeleton lines={3} label="Loading the deck" />
      ) : (
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
    </>
  );
}

function DeckView({ initial }: { initial: Deck }) {
  const [deck, setDeck] = useState(initial);
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const navigate = useNavigate();
  const close = () => setDialog(null);
  useDocumentTitle(deck.title);

  return (
    <>
      <p>
        <Link to="/decks">Back to your decks</Link>
      </p>
      <div className={styles.header}>
        <h1>{deck.title}</h1>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => setDialog("edit")}>
            Edit deck
          </Button>
          <Button variant="secondary" onClick={() => setDialog("delete")}>
            Delete deck
          </Button>
        </div>
      </div>
      {deck.description && <p className={styles.detailDescription}>{deck.description}</p>}
      <div className={styles.empty}>
        <p>This deck has no cards yet. Adding cards is coming in the next update.</p>
      </div>

      {dialog === "edit" && (
        <DeckFormModal
          deck={deck}
          onClose={close}
          onSaved={(next) => {
            setDeck(next);
            close();
          }}
        />
      )}
      {dialog === "delete" && (
        <DeleteDeckDialog
          deck={deck}
          onClose={close}
          onDeleted={() => navigate("/decks", { replace: true })}
        />
      )}
    </>
  );
}
