import { useState, type FormEvent } from "react";

import { cardsApi, getErrorMessage, isApiError, type Card } from "../../api";
import { CARDS_MAX, parseBulk } from "../../lib/cardRules";
import { toast } from "../../stores/toastStore";
import formStyles from "../account/Forms.module.css";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { TextAreaField } from "../ui/TextAreaField";
import styles from "./Cards.module.css";

interface Props {
  deckId: number;
  /** How many more cards the deck can take */
  room: number;
  onAdded: (cards: Card[]) => void;
  onClose: () => void;
}

const count = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;

/** Paste many cards, check the preview, save them all at once. */
export function BulkAddModal({ deckId, room, onAdded, onClose }: Props) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const { cards, errors } = parseBulk(text);
  const tooMany =
    cards.length > room
      ? [`A deck holds up to ${CARDS_MAX} cards. There is room for ${count(room)} more.`]
      : [];
  const problems = [...tooMany, ...errors, ...serverErrors];
  const ready = cards.length > 0 && errors.length === 0 && tooMany.length === 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setServerErrors([]);
    try {
      const added = await cardsApi.createMany(deckId, cards);
      toast.success(`${count(added.length)} added.`);
      onAdded(added);
    } catch (err) {
      const fields = isApiError(err) ? err.fields : undefined;
      const detail = fields?.cards ?? fields?.non_field_errors;
      setServerErrors(Array.isArray(detail) ? detail : [getErrorMessage(err)]);
      setSaving(false);
    }
  }

  return (
    <Modal title="Add many cards" onClose={onClose} busy={saving}>
      <form className={formStyles.form} onSubmit={submit} noValidate aria-label="Add many cards">
        <TextAreaField
          label="Cards, one per line"
          hint="front | back | hint (the hint is optional). Rows pasted from a spreadsheet work too."
          rows={8}
          value={text}
          data-autofocus
          onChange={(event) => {
            setText(event.target.value);
            setServerErrors([]);
          }}
        />
        {/* Announced politely while typing; the list below carries the detail */}
        <p role="status" className={styles.summary}>
          {text.trim()
            ? `${count(cards.length)} ready, ${errors.length} ${errors.length === 1 ? "line needs" : "lines need"} fixing.`
            : ""}
        </p>
        {problems.length > 0 && (
          <ul className={styles.problems} aria-label="Problems">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
        {cards.length > 0 && (
          // Focusable so keyboard users can scroll a long preview
          <div className={styles.preview} tabIndex={0} role="region" aria-label="Preview">
            <ol>
              {cards.map((card, index) => (
                <li key={index}>
                  <strong>{card.front}</strong> — {card.back}
                  {card.hint && <span className={styles.muted}> (hint: {card.hint})</span>}
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className={styles.formActions}>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={!ready}>
            {cards.length ? `Add ${count(cards.length)}` : "Add cards"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
