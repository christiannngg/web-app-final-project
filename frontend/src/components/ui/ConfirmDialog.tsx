import { useState, type ReactNode } from "react";

import { getErrorMessage } from "../../api";
import { Button } from "./Button";
import { Modal } from "./Modal";
import styles from "./ConfirmDialog.module.css";

interface Props {
  title: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  /** The confirm button's look; "danger" unless the action is harmless to confirm */
  variant?: "primary" | "danger";
  children: ReactNode;
}

/** "Are you sure?" for anything that can't be undone. Focus starts on Cancel. */
export function ConfirmDialog({
  title,
  confirmLabel,
  onConfirm,
  onClose,
  variant = "danger",
  children,
}: Props) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setWorking(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(getErrorMessage(err));
      setWorking(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose} busy={working}>
      {children}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onClose} disabled={working} data-autofocus>
          Cancel
        </Button>
        <Button variant={variant} onClick={() => void confirm()} loading={working}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
