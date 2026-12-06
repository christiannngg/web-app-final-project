import { useId, type TextareaHTMLAttributes } from "react";

import styles from "./TextField.module.css";

interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  errors?: string[];
  /** Receives the <textarea>. Typed loosely so form helpers can be spread in. */
  ref?: (element: HTMLTextAreaElement | null) => void;
}

/** Labelled multi-line input with the same hint and error behaviour as TextField. */
export function TextAreaField({ label, hint, errors, ref, rows = 3, ...rest }: TextAreaFieldProps) {
  const id = useId();
  const invalid = Boolean(errors?.length);
  const describedBy =
    [hint && `${id}-hint`, invalid && `${id}-error`].filter(Boolean).join(" ") || undefined;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      <textarea
        {...rest}
        ref={ref}
        id={id}
        rows={rows}
        className={`${styles.input} ${styles.textarea}`}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      {invalid && (
        <ul id={`${id}-error`} className={styles.errors}>
          {errors!.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
