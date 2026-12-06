import { decksApi, type Deck } from "../../api";
import { DESCRIPTION_MAX, descriptionError, TITLE_MAX, titleError } from "../../lib/deckRules";
import { collectErrors } from "../../lib/validation";
import { toast } from "../../stores/toastStore";
import { useAuthForm } from "../auth/useAuthForm";
import formStyles from "../account/Forms.module.css";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { TextAreaField } from "../ui/TextAreaField";
import { TextField } from "../ui/TextField";
import styles from "./Decks.module.css";

const FIELDS = ["title", "description"] as const;

interface Props {
  /** Leave out to create a new deck */
  deck?: Deck;
  onSaved: (deck: Deck) => void;
  onClose: () => void;
}

export function DeckFormModal({ deck, onSaved, onClose }: Props) {
  const { field, onSubmit, submitting, formError, alert } = useAuthForm({
    fields: FIELDS,
    initial: { title: deck?.title ?? "", description: deck?.description ?? "" },
    validate: (v) =>
      collectErrors({
        title: titleError(v.title),
        description: descriptionError(v.description),
      }),
    submit: async (v) => {
      const input = { title: v.title.trim(), description: v.description.trim() };
      const saved = deck ? await decksApi.update(deck.id, input) : await decksApi.create(input);
      toast.success(deck ? "Deck saved." : "Deck created.");
      onSaved(saved);
    },
  });

  return (
    <Modal title={deck ? "Edit deck" : "New deck"} onClose={onClose} busy={submitting}>
      <form
        className={formStyles.form}
        onSubmit={onSubmit}
        noValidate
        aria-label={deck ? "Edit deck" : "New deck"}
      >
        {formError && (
          <div ref={alert} role="alert" tabIndex={-1} className={formStyles.alert}>
            {formError}
          </div>
        )}
        <TextField
          label="Title"
          maxLength={TITLE_MAX}
          autoComplete="off"
          required
          data-autofocus
          {...field("title")}
        />
        <TextAreaField
          label="Description"
          hint={`Optional, up to ${DESCRIPTION_MAX} characters.`}
          maxLength={DESCRIPTION_MAX}
          {...field("description")}
        />
        <div className={styles.formActions}>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {deck ? "Save deck" : "Create deck"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
