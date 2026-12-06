import { useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { decksApi, foldersApi, type Deck, type Folder } from "../api";
import { DeckFormModal } from "../components/decks/DeckFormModal";
import styles from "../components/decks/Decks.module.css";
import { DeleteDeckDialog } from "../components/decks/DeleteDeckDialog";
import { DeleteFolderDialog } from "../components/decks/DeleteFolderDialog";
import { FolderFormModal } from "../components/decks/FolderFormModal";
import { FolderSidebar } from "../components/decks/FolderSidebar";
import folderStyles from "../components/decks/Folders.module.css";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { folderPath, type Filter } from "../lib/folderFilter";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";

const byName = (a: Folder, b: Folder) =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id;

async function loadBoth(signal: AbortSignal) {
  const [decks, folders] = await Promise.all([decksApi.list(signal), foldersApi.list(signal)]);
  return { decks, folders };
}

export function Decks() {
  useDocumentTitle("Decks");
  const { state, retry } = useLoad(loadBoth);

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
      {state && "data" in state && (
        <DeckList initialDecks={state.data.decks} initialFolders={state.data.folders} />
      )}
    </>
  );
}

function cardCount(n: number) {
  if (n === 0) return "No cards yet";
  return n === 1 ? "1 card" : `${n} cards`;
}

type Dialog =
  | { kind: "create" }
  | { kind: "edit" | "delete"; deck: Deck }
  | { kind: "new-folder" | "rename-folder" | "delete-folder" }
  | null;

/** What the address asks for: everything, unfiled decks, one folder, or something invalid. */
function readFilter(param: string | null): Filter | "invalid" {
  if (param === null) return "all";
  if (param === "none") return "none";
  return /^\d{1,18}$/.test(param) ? Number(param) : "invalid";
}

function DeckList({
  initialDecks,
  initialFolders,
}: {
  initialDecks: Deck[];
  initialFolders: Folder[];
}) {
  const [decks, setDecks] = useState(initialDecks);
  const [folders, setFolders] = useState(initialFolders);
  const [dialog, setDialog] = useState<Dialog>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = readFilter(params.get("folder"));
  const folder =
    typeof requested === "number" ? folders.find((f) => f.id === requested) : undefined;
  const missing = requested === "invalid" || (typeof requested === "number" && !folder);
  const filter: Filter = missing ? "all" : (requested as Filter);

  const close = () => setDialog(null);
  const newDeck = () => setDialog({ kind: "create" });
  const focusHeading = () => requestAnimationFrame(() => heading.current?.focus());

  const shown = missing
    ? []
    : decks.filter((d) =>
        filter === "all" ? true : filter === "none" ? d.folder === null : d.folder === filter,
      );
  const title = folder ? folder.name : filter === "none" ? "Unfiled decks" : "Your decks";
  useDocumentTitle(missing ? "Folder not found" : title);

  // The server lists the most recently changed first; a saved deck belongs at the top.
  const saved = (deck: Deck) => {
    setDecks((all) => [deck, ...all.filter((d) => d.id !== deck.id)]);
    close();
  };
  const deleted = (id: number) => {
    setDecks((all) => all.filter((d) => d.id !== id));
    close();
    // The button that opened the dialog is gone with its deck, so give focus somewhere sensible.
    focusHeading();
  };
  const folderCreated = (created: Folder) => {
    setFolders((all) => [...all, created].sort(byName));
    close();
    navigate(folderPath(created.id));
  };
  const folderRenamed = (renamed: Folder) => {
    setFolders((all) => all.map((f) => (f.id === renamed.id ? renamed : f)).sort(byName));
    close();
  };
  const folderDeleted = (id: number) => {
    setFolders((all) => all.filter((f) => f.id !== id));
    setDecks((all) => all.map((d) => (d.folder === id ? { ...d, folder: null } : d)));
    close();
    navigate(folderPath("all"), { replace: true });
    focusHeading();
  };

  const folderName = (id: number | null) => folders.find((f) => f.id === id)?.name;
  const inFolder = folder ? decks.filter((d) => d.folder === folder.id).length : 0;

  return (
    <div className={folderStyles.layout}>
      <FolderSidebar
        folders={folders}
        decks={decks}
        selected={filter}
        onNewFolder={() => setDialog({ kind: "new-folder" })}
      />

      <div>
        {missing ? (
          <>
            <div className={styles.header}>
              <h1 ref={heading} tabIndex={-1}>
                Folder not found
              </h1>
            </div>
            <p>That folder doesn't exist. It may have been deleted.</p>
            <p>
              <Link to={folderPath("all")}>Show all decks</Link>
            </p>
          </>
        ) : (
          <>
            <div className={styles.header}>
              <h1 ref={heading} tabIndex={-1}>
                {title}
              </h1>
              <div className={styles.actions}>
                {folder && (
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => setDialog({ kind: "rename-folder" })}
                    >
                      Rename folder
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setDialog({ kind: "delete-folder" })}
                    >
                      Delete folder
                    </Button>
                  </>
                )}
                {(decks.length > 0 || folder) && <Button onClick={newDeck}>New deck</Button>}
              </div>
            </div>

            {shown.length === 0 ? (
              <div className={styles.empty}>
                {folder ? (
                  <>
                    <p>
                      This folder is empty. Add a deck to it, or move one in by editing the deck.
                    </p>
                    <Button onClick={newDeck}>Create a deck in this folder</Button>
                  </>
                ) : decks.length === 0 ? (
                  <>
                    <p>You don't have any decks yet. A deck holds the flashcards for one topic.</p>
                    <Button onClick={newDeck}>Create your first deck</Button>
                  </>
                ) : (
                  <p>Every deck is in a folder.</p>
                )}
              </div>
            ) : (
              <ul className={styles.grid} aria-label="Decks">
                {shown.map((deck) => (
                  <li key={deck.id} className={styles.card}>
                    <h2>
                      <Link to={`/decks/${deck.id}`}>{deck.title}</Link>
                    </h2>
                    <p className={styles.description}>{deck.description}</p>
                    {folderName(deck.folder) && filter === "all" && (
                      <p className={folderStyles.where}>In {folderName(deck.folder)}</p>
                    )}
                    {deck.tags.length > 0 && (
                      <ul className={folderStyles.tags} aria-label={`Tags on ${deck.title}`}>
                        {deck.tags.map((tag) => (
                          <li key={tag} className={folderStyles.tag}>
                            {tag}
                          </li>
                        ))}
                      </ul>
                    )}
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
          </>
        )}
      </div>

      {dialog?.kind === "create" && (
        <DeckFormModal
          folders={folders}
          defaultFolderId={folder?.id ?? null}
          onSaved={saved}
          onClose={close}
        />
      )}
      {dialog?.kind === "edit" && (
        <DeckFormModal deck={dialog.deck} folders={folders} onSaved={saved} onClose={close} />
      )}
      {dialog?.kind === "delete" && (
        <DeleteDeckDialog
          deck={dialog.deck}
          onDeleted={() => deleted(dialog.deck.id)}
          onClose={close}
        />
      )}
      {dialog?.kind === "new-folder" && <FolderFormModal onSaved={folderCreated} onClose={close} />}
      {dialog?.kind === "rename-folder" && folder && (
        <FolderFormModal folder={folder} onSaved={folderRenamed} onClose={close} />
      )}
      {dialog?.kind === "delete-folder" && folder && (
        <DeleteFolderDialog
          folder={folder}
          deckCount={inFolder}
          onDeleted={() => folderDeleted(folder.id)}
          onClose={close}
        />
      )}
    </div>
  );
}
