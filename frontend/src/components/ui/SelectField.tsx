import { useId, type SelectHTMLAttributes } from "react";

import styles from "./TextField.module.css";

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hint?: string;
  errors?: string[];
  options: readonly string[];
  /** Receives the <select>. Typed loosely so form helpers written for inputs can be spread in. */
  ref?: (element: (HTMLSelectElement & HTMLInputElement) | null) => void;
}

/** Labelled drop-down with the same hint and error behaviour as TextField. */
export function SelectField({ label, hint, errors, options, ref, ...rest }: SelectFieldProps) {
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
      <select
        {...rest}
        ref={ref}
        id={id}
        className={styles.input}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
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
