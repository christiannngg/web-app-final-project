import { decksApi, isApiError, type Deck } from "../../api";
import { toast } from "../../stores/toastStore";
import { ConfirmDialog } from "../ui/ConfirmDialog";

interface Props {
  deck: Deck;
  onDeleted: () => void;
  onClose: () => void;
}

export function DeleteDeckDialog({ deck, onDeleted, onClose }: Props) {
  async function remove() {
    try {
      await decksApi.remove(deck.id);
    } catch (err) {
      // Already gone (deleted in another tab): that is what was asked for.
      if (!isApiError(err) || err.status !== 404) throw err;
    }
    toast.success("Deck deleted.");
    onDeleted();
  }

  return (
    <ConfirmDialog
      title="Delete this deck?"
      confirmLabel="Delete deck"
      onConfirm={remove}
      onClose={onClose}
    >
      <p>
        <strong>{deck.title}</strong> and everything in it will be permanently deleted.
      </p>
    </ConfirmDialog>
  );
}
