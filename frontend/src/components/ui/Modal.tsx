import { useEffect, useId, useRef, type ReactNode } from "react";

import styles from "./Modal.module.css";

interface ModalProps {
  title: string;
  /** Called for Escape. The parent decides by removing the modal. */
  onClose: () => void;
  /** True while saving or deleting, so the dialog can't vanish half-way through */
  busy?: boolean;
  children: ReactNode;
}

/**
 * A dialog that is open for as long as it is rendered. The native <dialog> keeps focus inside,
 * makes the page behind inert and handles Escape; on closing we return focus to what opened it.
 * Mark the control that should get focus first with data-autofocus.
 */
export function Modal({ title, onClose, busy = false, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      // A browser may close it anyway (a second Escape); keep the page's state in step.
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
}
