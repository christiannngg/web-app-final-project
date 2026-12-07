import { useCallback, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { decksApi, foldersApi, isApiError, type Deck, type Folder } from "../api";
import { CardSection } from "../components/cards/CardSection";
import { DeckFormModal } from "../components/decks/DeckFormModal";
import styles from "../components/decks/Decks.module.css";
import folderStyles from "../components/decks/Folders.module.css";
import { DeleteDeckDialog } from "../components/decks/DeleteDeckDialog";
import { Button } from "../components/ui/Button";
import { ShareControls } from "../components/sharing/ShareControls";
import { ExportButton } from "../components/portability/ExportButton";
import { LinkButton } from "../components/ui/LinkButton";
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
        const [deck, folders] = await Promise.all([
          decksApi.get(id, signal),
          foldersApi.list(signal),
        ]);
        return { deck, folders };
      } catch (err) {
        if (isApiError(err) && err.status === 404) return null;
        throw err;
      }
    },
    [id],
  );
  const { state, retry } = useLoad(fetcher);

  if (state && "data" in state) {
    return state.data ? (
      <DeckView initial={state.data.deck} folders={state.data.folders} />
    ) : (
      <NotFound />
    );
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

function DeckView({ initial, folders }: { initial: Deck; folders: Folder[] }) {
  const [deck, setDeck] = useState(initial);
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const navigate = useNavigate();
  const close = () => setDialog(null);
  useDocumentTitle(deck.title);
  const folder = folders.find((f) => f.id === deck.folder);

  return (
    <>
      <p>
        <Link to="/decks">Back to your decks</Link>
      </p>
      <div className={styles.header}>
        <h1>{deck.title}</h1>
        <div className={styles.actions}>
          <LinkButton to={`/decks/${deck.id}/study`}>Study this deck</LinkButton>
          <Button variant="secondary" onClick={() => setDialog("edit")}>
            Edit deck
          </Button>
          <LinkButton to={`/generate?deck=${deck.id}`} variant="secondary">
            Generate cards
          </LinkButton>
          <ExportButton deck={deck}>Export CSV</ExportButton>
          <Button variant="secondary" onClick={() => setDialog("delete")}>
            Delete deck
          </Button>
        </div>
      </div>
      {deck.attribution && (
        <p className={folderStyles.where}>
          Copied from {deck.attribution}. This copy is yours to edit.
        </p>
      )}
      {deck.description && <p className={styles.detailDescription}>{deck.description}</p>}
      {folder && (
        <p className={folderStyles.where}>
          In <Link to={`/decks?folder=${folder.id}`}>{folder.name}</Link>
        </p>
      )}
      {deck.tags.length > 0 && (
        <ul className={folderStyles.tags} aria-label="Tags">
          {deck.tags.map((tag) => (
            <li key={tag} className={folderStyles.tag}>
              {tag}
            </li>
          ))}
        </ul>
      )}
      <ShareControls deck={deck} onChange={setDeck} />
      <CardSection deckId={deck.id} />

      {dialog === "edit" && (
        <DeckFormModal
          deck={deck}
          folders={folders}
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
