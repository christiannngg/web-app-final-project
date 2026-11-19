import styles from "./Skeleton.module.css";

interface SkeletonProps {
  /** Number of text-like lines to show */
  lines?: number;
  /** Render as a block (e.g. card/image placeholder) instead of lines */
  block?: boolean;
  label?: string;
}

/** Placeholder shown while content loads. Announced once as "Loading", not per line. */
export function Skeleton({ lines = 3, block = false, label = "Loading content" }: SkeletonProps) {
  return (
    <div role="status" aria-busy="true">
      <span className="visually-hidden">{label}</span>
      <div aria-hidden="true">
        {block ? (
          <div className={`${styles.shimmer} ${styles.block}`} />
        ) : (
          Array.from({ length: lines }, (_, i) => (
            <div
              key={i}
              className={`${styles.shimmer} ${styles.line} ${i === lines - 1 ? styles.short : ""}`}
            />
          ))
        )}
      </div>
    </div>
  );
}
