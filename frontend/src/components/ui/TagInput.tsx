import { useId, useRef, useState } from "react";

import { addTags, tagsError, TAGS_MAX } from "../../lib/deckRules";
import { Button } from "./Button";
import fieldStyles from "./TextField.module.css";
import styles from "./TagInput.module.css";

interface Props {
  label: string;
  tags: string[];
  onTagsChange: (tags: string[]) => void;
  /** What has been typed but not turned into a tag yet; the form adds it when it is saved. */
  pending: string;
  onPendingChange: (text: string) => void;
  /** Problems reported by the server */
  errors?: string[];
  /** Receives the text box, so a form can move focus to it */
  inputRef?: (element: HTMLInputElement | null) => void;
}

/**
 * Tags as chips, each with a remove button, and a box to type more into. Enter or a comma makes
 * what is typed into a tag. Everything works from the keyboard; Enter doesn't save the form
 * while there is text to turn into a tag.
 */
export function TagInput({
  label,
  tags,
  onTagsChange,
  pending,
  onPendingChange,
  errors,
  inputRef,
}: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const messages = [...(problem ? [problem] : []), ...(errors ?? [])];
  const invalid = messages.length > 0;
  const describedBy = [`${id}-hint`, invalid && `${id}-error`].filter(Boolean).join(" ");

  /** Turns the typed text into tags. Returns false (and says why) when that isn't possible. */
  function commit(text: string): boolean {
    if (!text.trim()) {
      onPendingChange("");
      return true;
    }
    const next = addTags(tags, text);
    const why = tagsError(next);
    if (why) {
      onPendingChange(text);
      setProblem(why);
      return false;
    }
    setProblem(null);
    onTagsChange(next);
    onPendingChange("");
    return true;
  }

  function remove(tag: string) {
    onTagsChange(tags.filter((t) => t !== tag));
    setProblem(null);
    input.current?.focus(); // the button that was used is gone
  }

  return (
    <div className={fieldStyles.field}>
      <label htmlFor={id} className={fieldStyles.label}>
        {label}
      </label>
      <p id={`${id}-hint`} className={fieldStyles.hint}>
        Optional, up to {TAGS_MAX}. Press Enter or type a comma to add one.
      </p>
      {tags.length > 0 && (
        <ul className={styles.chips} aria-label="Tags on this deck">
          {tags.map((tag) => (
            <li key={tag} className={styles.chip}>
              <span className={styles.chipText}>{tag}</span>
              <button
                type="button"
                className={styles.remove}
                aria-label={`Remove tag ${tag}`}
                onClick={() => remove(tag)}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.add}>
        <input
          id={id}
          ref={(element) => {
            input.current = element;
            inputRef?.(element);
          }}
          className={fieldStyles.input}
          value={pending}
          autoComplete="off"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            const { value } = event.target;
            if (value.includes(",")) commit(value);
            else {
              setProblem(null);
              onPendingChange(value);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && pending.trim()) {
              event.preventDefault();
              commit(pending);
            }
          }}
          onBlur={() => {
            if (pending.trim()) commit(pending);
          }}
        />
        <Button variant="secondary" onClick={() => commit(pending)} disabled={!pending.trim()}>
          Add tag
        </Button>
      </div>
      {invalid && (
        <ul id={`${id}-error`} className={fieldStyles.errors}>
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
