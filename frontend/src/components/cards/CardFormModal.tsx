import { cardsApi, type Card } from "../../api";
import { HINT_MAX, hintError, SIDE_MAX, sideError } from "../../lib/cardRules";
import { collectErrors } from "../../lib/validation";
import { toast } from "../../stores/toastStore";
import formStyles from "../account/Forms.module.css";
import { useAuthForm } from "../auth/useAuthForm";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { TextAreaField } from "../ui/TextAreaField";
import { TextField } from "../ui/TextField";
import styles from "./Cards.module.css";

const FIELDS = ["front", "back", "hint"] as const;

interface Props {
  deckId: number;
  /** Leave out to add a new card */
  card?: Card;
  onSaved: (card: Card) => void;
  onClose: () => void;
}

export function CardFormModal({ deckId, card, onSaved, onClose }: Props) {
  const { field, onSubmit, submitting, formError, alert } = useAuthForm({
    fields: FIELDS,
    initial: { front: card?.front ?? "", back: card?.back ?? "", hint: card?.hint ?? "" },
    validate: (v) =>
      collectErrors({
        front: sideError(v.front, "front"),
        back: sideError(v.back, "back"),
        hint: hintError(v.hint),
      }),
    submit: async (v) => {
      const input = { front: v.front.trim(), back: v.back.trim(), hint: v.hint.trim() };
      const saved = card
        ? await cardsApi.update(deckId, card.id, input)
        : await cardsApi.create(deckId, input);
      toast.success(card ? "Card saved." : "Card added.");
      onSaved(saved);
    },
  });
  const title = card ? "Edit card" : "New card";

  return (
    <Modal title={title} onClose={onClose} busy={submitting}>
      <form className={formStyles.form} onSubmit={onSubmit} noValidate aria-label={title}>
        {formError && (
          <div ref={alert} role="alert" tabIndex={-1} className={formStyles.alert}>
            {formError}
          </div>
        )}
        <TextAreaField
          label="Front"
          hint="The question or prompt."
          maxLength={SIDE_MAX}
          required
          data-autofocus
          {...field("front")}
        />
        <TextAreaField
          label="Back"
          hint="The answer."
          maxLength={SIDE_MAX}
          required
          {...field("back")}
        />
        <TextField
          label="Hint"
          hint="Optional."
          maxLength={HINT_MAX}
          autoComplete="off"
          {...field("hint")}
        />
        <div className={styles.formActions}>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {card ? "Save card" : "Add card"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
