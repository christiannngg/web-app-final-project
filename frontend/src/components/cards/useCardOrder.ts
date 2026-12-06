import { useRef, useState } from "react";

import { cardsApi, getErrorMessage, type Card } from "../../api";
import { toast } from "../../stores/toastStore";

/**
 * Shows a new order at once and saves it behind the scenes. Saves are sent one after another, so
 * quick successive moves can't arrive out of order. If any fails, the server's order is reloaded.
 */
export function useCardOrder(deckId: number, setCards: (cards: Card[]) => void) {
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const queue = useRef(Promise.resolve());
  const waiting = useRef(0);
  const failure = useRef<unknown>(null);

  async function settle() {
    waiting.current -= 1;
    if (waiting.current > 0) return;
    const error = failure.current;
    failure.current = null;
    if (!error) return setStatus("saved");
    toast.error(`The new order wasn't saved. ${getErrorMessage(error)}`);
    setStatus("idle");
    try {
      setCards(await cardsApi.list(deckId));
    } catch {
      toast.error("Reload the page to see the saved order.");
    }
  }

  function save(next: Card[]) {
    setCards(next);
    setStatus("saving");
    waiting.current += 1;
    const ids = next.map((card) => card.id);
    queue.current = queue.current
      .then(() => cardsApi.reorder(deckId, ids))
      .catch((error: unknown) => {
        failure.current = error;
      })
      .then(settle);
  }

  return { save, status, reset: () => setStatus("idle") };
}
