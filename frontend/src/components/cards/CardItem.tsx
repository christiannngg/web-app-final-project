import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import type { Card } from "../../api";
import { Button } from "../ui/Button";
import styles from "./Cards.module.css";

interface Props {
  card: Card;
  number: number;
  total: number;
  onMove: (by: -1 | 1) => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** One card in the list. It can be dragged by its handle, or moved with the two buttons. */
export function CardItem({ card, number, total, onMove, onEdit, onDelete }: Props) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: card.id });
  const first = number === 1;
  const last = number === total;

  return (
    <li
      ref={setNodeRef}
      className={`${styles.card} ${isDragging ? styles.dragging : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={`Card ${number}`}
    >
      <div className={styles.cardHead}>
        <button
          type="button"
          ref={setActivatorNodeRef}
          className={styles.handle}
          data-focus={`drag-${card.id}`}
          {...attributes}
          {...listeners}
          aria-label={`Drag card ${number} to reorder`}
        >
          <span aria-hidden="true">⠿</span>
        </button>
        <span className={styles.number}>Card {number}</span>
      </div>
      <dl className={styles.sides}>
        <div>
          <dt>Front</dt>
          <dd>{card.front}</dd>
        </div>
        <div>
          <dt>Back</dt>
          <dd>{card.back}</dd>
        </div>
        {card.hint && (
          <div>
            <dt>Hint</dt>
            <dd>{card.hint}</dd>
          </div>
        )}
      </dl>
      <div className={styles.actions}>
        {/* aria-disabled, not disabled: focus must not be thrown away at the top or bottom */}
        <Button
          variant="secondary"
          data-focus={`up-${card.id}`}
          aria-label={`Move card ${number} up`}
          aria-disabled={first || undefined}
          onClick={() => !first && onMove(-1)}
        >
          Move up
        </Button>
        <Button
          variant="secondary"
          data-focus={`down-${card.id}`}
          aria-label={`Move card ${number} down`}
          aria-disabled={last || undefined}
          onClick={() => !last && onMove(1)}
        >
          Move down
        </Button>
        <Button variant="secondary" aria-label={`Edit card ${number}`} onClick={onEdit}>
          Edit
        </Button>
        <Button variant="secondary" aria-label={`Delete card ${number}`} onClick={onDelete}>
          Delete
        </Button>
      </div>
    </li>
  );
}
