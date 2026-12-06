import { useState } from "react";
import { Link } from "react-router-dom";

import type { Deck, Folder } from "../../api";
import { folderPath, type Filter } from "../../lib/folderFilter";
import { Button } from "../ui/Button";
import styles from "./Folders.module.css";

interface Props {
  folders: Folder[];
  decks: Deck[];
  selected: Filter;
  onNewFolder: () => void;
}

/** The folders as a tree: each can be opened to show its decks, or chosen to filter the list. */
export function FolderSidebar({ folders, decks, selected, onNewFolder }: Props) {
  const [open, setOpen] = useState<Set<number>>(
    () => new Set(typeof selected === "number" ? [selected] : []),
  );
  const toggle = (id: number) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const unfiled = decks.filter((d) => d.folder === null).length;

  return (
    <nav className={styles.sidebar} aria-label="Folders">
      <h2>Folders</h2>
      <ul className={styles.tree}>
        <li>
          <div className={styles.row}>
            <span className={styles.spacer} />
            <Link
              to={folderPath("all")}
              className={styles.folderLink}
              aria-current={selected === "all" ? "page" : undefined}
            >
              <span>All decks</span>
              <span className={styles.count}>{decks.length}</span>
            </Link>
          </div>
        </li>
        {folders.map((folder) => {
          const inside = decks.filter((d) => d.folder === folder.id);
          const expanded = open.has(folder.id);
          const listId = `folder-decks-${folder.id}`;
          return (
            <li key={folder.id}>
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.toggle}
                  aria-expanded={expanded}
                  aria-controls={expanded ? listId : undefined}
                  aria-label={`${expanded ? "Hide" : "Show"} decks in ${folder.name}`}
                  onClick={() => toggle(folder.id)}
                >
                  <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
                </button>
                <Link
                  to={folderPath(folder.id)}
                  className={styles.folderLink}
                  aria-current={selected === folder.id ? "page" : undefined}
                >
                  <span className={styles.folderName}>{folder.name}</span>
                  <span className={styles.count}>{inside.length}</span>
                </Link>
              </div>
              {expanded && (
                <div id={listId} className={styles.branch}>
                  {inside.length === 0 ? (
                    <p>This folder is empty.</p>
                  ) : (
                    <ul className={styles.subtree}>
                      {inside.map((deck) => (
                        <li key={deck.id}>
                          <Link to={`/decks/${deck.id}`}>{deck.title}</Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          );
        })}
        <li>
          <div className={styles.row}>
            <span className={styles.spacer} />
            <Link
              to={folderPath("none")}
              className={styles.folderLink}
              aria-current={selected === "none" ? "page" : undefined}
            >
              <span>Unfiled</span>
              <span className={styles.count}>{unfiled}</span>
            </Link>
          </div>
        </li>
      </ul>
      <Button variant="secondary" onClick={onNewFolder}>
        New folder
      </Button>
    </nav>
  );
}
