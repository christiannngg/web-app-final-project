import { useEffect, useId, useRef, useState } from "react";

import { DUE_STATUSES, type DueStatus } from "../../api";
import { useDebouncedValue } from "../../lib/useDebouncedValue";
import { Spinner } from "../ui/Spinner";
import styles from "./Search.module.css";

export const DEBOUNCE_MS = 300;

const DUE_LABELS: Record<DueStatus, string> = {
  due: "Due today",
  new: "New (never studied)",
  later: "Studied, due later",
};

interface SearchBarProps {
  /** What the address currently holds */
  q: string;
  tag: string;
  due: DueStatus | "";
  /** Every tag on the person's decks */
  tags: string[];
  /** Results are on their way */
  busy: boolean;
  onChange: (changes: { q?: string; tag?: string; due?: DueStatus | "" }) => void;
}

/**
 * The text box waits until typing pauses before it changes the address (and so asks the server),
 * so a search isn't sent for every key press. When the address changes some other way (Clear
 * filters, picking a folder), the box follows it, unless the person is in the middle of typing.
 */
export function SearchBar({ q, tag, due, tags, busy, onChange }: SearchBarProps) {
  const id = useId();
  const [text, setText] = useState(q);
  const settled = useDebouncedValue(text, DEBOUNCE_MS);

  // Only a pause in typing changes the address; remember what was last sent so a re-render, or
  // a new `onChange`, never sends the same text twice.
  const sent = useRef(q);
  useEffect(() => {
    if (settled === sent.current) return;
    sent.current = settled;
    onChange({ q: settled });
  }, [settled, onChange]);

  // The address's `q` just changed. If it was our own push, the box already shows it (or the
  // person has typed on since). Otherwise it was changed elsewhere, so show what it now says.
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    if (text === settled) setText(q);
  }

  const typing = text !== "" && text !== settled;
  return (
    <form
      className={styles.bar}
      role="search"
      aria-label="Search your decks"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className={styles.searchField}>
        <label className={styles.label} htmlFor={`${id}-q`}>
          Search decks and cards
        </label>
        <div className={styles.inputWrap}>
          <input
            id={`${id}-q`}
            type="search"
            className={styles.input}
            value={text}
            maxLength={100}
            autoComplete="off"
            placeholder="Words from a title or a card"
            onChange={(event) => setText(event.target.value)}
          />
          {(typing || busy) && (
            <span className={styles.spinner}>
              <Spinner size="sm" label="Searching" />
            </span>
          )}
        </div>
      </div>
      <div className={styles.filter}>
        <label className={styles.label} htmlFor={`${id}-tag`}>
          Tag
        </label>
        <select
          id={`${id}-tag`}
          className={styles.select}
          value={tag}
          onChange={(event) => onChange({ tag: event.target.value })}
        >
          <option value="">Any tag</option>
          {/* A tag in the address that no deck has any more must still be shown, so it can be seen and cleared. */}
          {tag && !tags.includes(tag) && <option value={tag}>{tag}</option>}
          {tags.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.filter}>
        <label className={styles.label} htmlFor={`${id}-due`}>
          Study status
        </label>
        <select
          id={`${id}-due`}
          className={styles.select}
          value={due}
          onChange={(event) => onChange({ due: event.target.value as DueStatus | "" })}
        >
          <option value="">Any status</option>
          {DUE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {DUE_LABELS[status]}
            </option>
          ))}
        </select>
      </div>
    </form>
  );
}
