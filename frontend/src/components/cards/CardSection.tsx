import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { cardsApi, isApiError, type Card } from "../../api";
import { CARDS_MAX } from "../../lib/cardRules";
import { useLoad } from "../../lib/useLoad";
import { toast } from "../../stores/toastStore";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { Skeleton } from "../ui/Skeleton";
import { Spinner } from "../ui/Spinner";
import { BulkAddModal } from "./BulkAddModal";
import { CardFormModal } from "./CardFormModal";
import { CardItem } from "./CardItem";
import styles from "./Cards.module.css";
import { useCardOrder } from "./useCardOrder";

/** The cards of one deck, on its page. */
export function CardSection({ deckId }: { deckId: number }) {
  const fetcher = useCallback((signal: AbortSignal) => cardsApi.list(deckId, signal), [deckId]);
  const { state, retry } = useLoad(fetcher);

  if (state && "data" in state) return <CardList deckId={deckId} initial={state.data} />;
  return (
    <section>
      <h2>Cards</h2>
      {state === null ? (
        <Skeleton lines={4} label="Loading the cards" />
      ) : (
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
    </section>
  );
}

type Dialog = { kind: "add" } | { kind: "bulk" } | { kind: "edit" | "delete"; card: Card } | null;

function CardList({ deckId, initial }: { deckId: number; initial: Card[] }) {
  const [cards, setCards] = useState(initial);
  const [dialog, setDialog] = useState<Dialog>(null);
  const order = useCardOrder(deckId, setCards);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const refocus = useRef<string | null>(null);
  const full = cards.length >= CARDS_MAX;
  const close = () => setDialog(null);

  // Re-ordering moves elements around, which can drop focus. Put it back where it was.
  useLayoutEffect(() => {
    if (!refocus.current) return;
    list.current?.querySelector<HTMLElement>(`[data-focus="${refocus.current}"]`)?.focus();
    refocus.current = null;
  }, [cards]);

  const sensors = useSensors(
    // A few pixels of movement before it counts, so a click on the handle isn't a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const indexOf = (id: UniqueIdentifier) => cards.findIndex((card) => card.id === id);
  const place = (id: UniqueIdentifier) => `position ${indexOf(id) + 1} of ${cards.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up the card at ${place(active.id)}.`,
    onDragOver: ({ over }) => (over ? `Over ${place(over.id)}.` : undefined),
    onDragEnd: ({ over }) => (over ? `Card dropped at ${place(over.id)}.` : "Card dropped."),
    onDragCancel: () => "Move cancelled.",
  };

  function move(from: number, to: number, focus: string) {
    refocus.current = focus;
    order.save(arrayMove(cards, from, to));
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    move(indexOf(active.id), indexOf(over.id), `drag-${active.id}`);
  }

  // Any other change makes an earlier "Order saved." out of date.
  function changed(next: Card[]) {
    setCards(next);
    order.reset();
    close();
  }

  async function remove(card: Card) {
    try {
      await cardsApi.remove(deckId, card.id);
    } catch (err) {
      // Already gone (deleted in another tab): that is what was asked for.
      if (!isApiError(err) || err.status !== 404) throw err;
    }
    toast.success("Card deleted.");
    changed(cards.filter((c) => c.id !== card.id));
    requestAnimationFrame(() => heading.current?.focus());
  }

  const addButtons = (
    <div className={styles.actions}>
      <Button onClick={() => setDialog({ kind: "add" })} disabled={full}>
        Add card
      </Button>
      <Button variant="secondary" onClick={() => setDialog({ kind: "bulk" })} disabled={full}>
        Add many
      </Button>
    </div>
  );

  return (
    <section aria-labelledby="cards-heading">
      <div className={styles.header}>
        <h2 id="cards-heading" ref={heading} tabIndex={-1}>
          Cards ({cards.length})
        </h2>
        {cards.length > 0 && addButtons}
      </div>
      {full && <p>This deck has reached its limit of {CARDS_MAX} cards.</p>}

      {cards.length === 0 ? (
        <div className={styles.empty}>
          <p>This deck has no cards yet. Add one at a time, or paste many at once.</p>
          {addButtons}
        </div>
      ) : (
        <>
          <p role="status" className={styles.orderStatus}>
            {order.status === "saving" && (
              <>
                <Spinner size="sm" label="Saving" /> Saving the new order…
              </>
            )}
            {order.status === "saved" && "Order saved."}
          </p>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={onDragEnd}
            accessibility={{ announcements }}
          >
            <SortableContext
              items={cards.map((card) => card.id)}
              strategy={verticalListSortingStrategy}
            >
              <ol ref={list} className={styles.list} aria-label="Cards in order">
                {cards.map((card, index) => (
                  <CardItem
                    key={card.id}
                    card={card}
                    number={index + 1}
                    total={cards.length}
                    onMove={(by) => move(index, index + by, `${by < 0 ? "up" : "down"}-${card.id}`)}
                    onEdit={() => setDialog({ kind: "edit", card })}
                    onDelete={() => setDialog({ kind: "delete", card })}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        </>
      )}

      {dialog?.kind === "add" && (
        <CardFormModal
          deckId={deckId}
          onClose={close}
          onSaved={(card) => changed([...cards, card])}
        />
      )}
      {dialog?.kind === "edit" && (
        <CardFormModal
          deckId={deckId}
          card={dialog.card}
          onClose={close}
          onSaved={(saved) => changed(cards.map((c) => (c.id === saved.id ? saved : c)))}
        />
      )}
      {dialog?.kind === "bulk" && (
        <BulkAddModal
          deckId={deckId}
          room={CARDS_MAX - cards.length}
          onClose={close}
          onAdded={(added) => changed([...cards, ...added])}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title="Delete this card?"
          confirmLabel="Delete card"
          onConfirm={() => remove(dialog.card)}
          onClose={close}
        >
          <p>
            <strong>{dialog.card.front}</strong> will be permanently deleted.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
