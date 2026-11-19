import styles from "./Spinner.module.css";

interface SpinnerProps {
  /** Announced to screen readers, e.g. "Saving deck" */
  label?: string;
  size?: "sm" | "md" | "lg";
}

export function Spinner({ label = "Loading", size = "md" }: SpinnerProps) {
  return (
    <span role="status" className={styles.wrap}>
      <span className={`${styles.spinner} ${styles[size]}`} aria-hidden="true" />
      <span className="visually-hidden">{label}</span>
    </span>
  );
}
