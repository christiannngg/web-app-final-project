import { useId, type InputHTMLAttributes } from "react";

import styles from "./CheckboxField.module.css";

interface CheckboxFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "onChange" | "checked"> {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Receives the <input>. Typed loosely so form helpers written for inputs can be spread in. */
  ref?: (element: HTMLInputElement | null) => void;
}

/** A labelled checkbox. The whole label is clickable and the hint is read with it. */
export function CheckboxField({ label, hint, checked, onChange, ref, ...rest }: CheckboxFieldProps) {
  const id = useId();
  return (
    <div className={styles.field}>
      <input
        {...rest}
        ref={ref}
        id={id}
        type="checkbox"
        className={styles.box}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      <div>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className={styles.hint}>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
