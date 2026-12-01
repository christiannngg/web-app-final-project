import { useId, useState, type InputHTMLAttributes, type Ref } from "react";

import styles from "./TextField.module.css";

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Always-visible help text under the label */
  hint?: string;
  /** Messages shown under the input; also marks the field invalid */
  errors?: string[];
  ref?: Ref<HTMLInputElement>;
}

/** Labelled input with inline errors. Password fields get a show/hide button. */
export function TextField({ label, hint, errors, type = "text", ref, ...rest }: TextFieldProps) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";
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
      <div className={styles.control}>
        <input
          {...rest}
          ref={ref}
          id={id}
          type={isPassword && revealed ? "text" : type}
          className={styles.input}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
        />
        {isPassword && (
          <button
            type="button"
            className={styles.reveal}
            onClick={() => setRevealed((r) => !r)}
            aria-label={`${revealed ? "Hide" : "Show"} ${label.toLowerCase()}`}
          >
            {revealed ? "Hide" : "Show"}
          </button>
        )}
      </div>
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
