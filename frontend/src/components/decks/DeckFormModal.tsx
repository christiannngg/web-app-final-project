import { useState } from "react";

import { decksApi, type Deck, type Folder } from "../../api";
import {
  addTags,
  DESCRIPTION_MAX,
  descriptionError,
  tagsError,
  TITLE_MAX,
  titleError,
} from "../../lib/deckRules";
import { collectErrors } from "../../lib/validation";
import { toast } from "../../stores/toastStore";
import { useAuthForm } from "../auth/useAuthForm";
import formStyles from "../account/Forms.module.css";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { SelectField } from "../ui/SelectField";
import { TagInput } from "../ui/TagInput";
import { TextAreaField } from "../ui/TextAreaField";
import { TextField } from "../ui/TextField";
import styles from "./Decks.module.css";

// "tags" has no text value of its own (the chips are kept below); it is listed so that the
// server's complaints about tags are shown next to them and focus can go there.
const FIELDS = ["title", "description", "folder", "tags"] as const;
const NO_FOLDER = "No folder";

interface Props {
  /** Leave out to create a new deck */
  deck?: Deck;
  /** The person's folders, for the folder choice */
  folders: Folder[];
  /** For a new deck: the folder to start in */
  defaultFolderId?: number | null;
  onSaved: (deck: Deck) => void;
  onClose: () => void;
}

export function DeckFormModal({ deck, folders, defaultFolderId = null, onSaved, onClose }: Props) {
  const [tags, setTags] = useState(deck?.tags ?? []);
  const [pending, setPending] = useState("");
  const folderId = deck ? deck.folder : defaultFolderId;
  const startFolder = folders.find((f) => f.id === folderId)?.name ?? NO_FOLDER;

  const { field, onSubmit, submitting, formError, alert } = useAuthForm({
    fields: FIELDS,
    initial: {
      title: deck?.title ?? "",
      description: deck?.description ?? "",
      folder: startFolder,
      tags: "",
    },
    // Text typed into the tag box but not yet added still counts.
    validate: (v) =>
      collectErrors({
        title: titleError(v.title),
        description: descriptionError(v.description),
        tags: tagsError(addTags(tags, pending)),
      }),
    submit: async (v) => {
      const input = {
        title: v.title.trim(),
        description: v.description.trim(),
        folder: folders.find((f) => f.name === v.folder)?.id ?? null,
        tags: addTags(tags, pending),
      };
      const saved = deck ? await decksApi.update(deck.id, input) : await decksApi.create(input);
      toast.success(deck ? "Deck saved." : "Deck created.");
      onSaved(saved);
    },
  });
  const tagField = field("tags");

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
        <SelectField
          label="Folder"
          options={[NO_FOLDER, ...folders.map((f) => f.name)]}
          {...field("folder")}
        />
        <TagInput
          label="Tags"
          tags={tags}
          onTagsChange={setTags}
          pending={pending}
          onPendingChange={setPending}
          errors={tagField.errors}
          inputRef={tagField.ref}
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
