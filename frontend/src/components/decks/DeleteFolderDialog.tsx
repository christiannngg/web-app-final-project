import { foldersApi, isApiError, type Folder } from "../../api";
import { toast } from "../../stores/toastStore";
import { ConfirmDialog } from "../ui/ConfirmDialog";

interface Props {
  folder: Folder;
  /** How many decks are in it right now */
  deckCount: number;
  onDeleted: () => void;
  onClose: () => void;
}

export function DeleteFolderDialog({ folder, deckCount, onDeleted, onClose }: Props) {
  async function remove() {
    try {
      await foldersApi.remove(folder.id);
    } catch (err) {
      // Already gone (deleted in another tab): that is what was asked for.
      if (!isApiError(err) || err.status !== 404) throw err;
    }
    toast.success("Folder deleted.");
    onDeleted();
  }

  return (
    <ConfirmDialog
      title="Delete this folder?"
      confirmLabel="Delete folder"
      onConfirm={remove}
      onClose={onClose}
    >
      <p>
        <strong>{folder.name}</strong> will be deleted.{" "}
        {deckCount === 0
          ? "It has no decks."
          : `Its ${deckCount === 1 ? "deck is" : `${deckCount} decks are`} not deleted; ${
              deckCount === 1 ? "it moves" : "they move"
            } to Unfiled.`}
      </p>
    </ConfirmDialog>
  );
}
