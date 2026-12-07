import { useToastStore } from "../../stores/toastStore";
import styles from "./ToastRegion.module.css";

/** Renders all toasts. Errors use role="alert" (assertive); others use role="status" (polite). */
export function ToastRegion() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <div className={styles.region} role="region" aria-label="Notifications">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`${styles.toast} ${styles[t.kind]}`}
          role={t.kind === "error" ? "alert" : "status"}
        >
          <p className={styles.message}>{t.message}</p>
          <button
            type="button"
            className={styles.close}
            onClick={() => dismiss(t.id)}
            aria-label="Dismiss notification"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      ))}
    </div>
  );
}
