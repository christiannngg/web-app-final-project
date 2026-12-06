import { foldersApi, type Folder } from "../../api";
import { FOLDER_NAME_MAX, folderNameError } from "../../lib/deckRules";
import { collectErrors } from "../../lib/validation";
import { toast } from "../../stores/toastStore";
import formStyles from "../account/Forms.module.css";
import { useAuthForm } from "../auth/useAuthForm";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { TextField } from "../ui/TextField";
import styles from "./Decks.module.css";

interface Props {
  /** Leave out to create a new folder */
  folder?: Folder;
  onSaved: (folder: Folder) => void;
  onClose: () => void;
}

export function FolderFormModal({ folder, onSaved, onClose }: Props) {
  const title = folder ? "Rename folder" : "New folder";
  const { field, onSubmit, submitting, formError, alert } = useAuthForm({
    fields: ["name"] as const,
    initial: { name: folder?.name ?? "" },
    validate: (v) => collectErrors({ name: folderNameError(v.name) }),
    submit: async (v) => {
      const name = v.name.trim();
      const saved = folder
        ? await foldersApi.rename(folder.id, name)
        : await foldersApi.create(name);
      toast.success(folder ? "Folder renamed." : "Folder created.");
      onSaved(saved);
    },
  });

  return (
    <Modal title={title} onClose={onClose} busy={submitting}>
      <form className={formStyles.form} onSubmit={onSubmit} noValidate aria-label={title}>
        {formError && (
          <div ref={alert} role="alert" tabIndex={-1} className={formStyles.alert}>
            {formError}
          </div>
        )}
        <TextField
          label="Name"
          maxLength={FOLDER_NAME_MAX}
          autoComplete="off"
          required
          data-autofocus
          {...field("name")}
        />
        <div className={styles.formActions}>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {folder ? "Save name" : "Create folder"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
