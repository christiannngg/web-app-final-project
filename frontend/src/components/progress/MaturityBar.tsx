import { useId } from "react";

import type { StudyStats } from "../../api";
import { maturitySummary, plural } from "../../lib/progress";
import styles from "./Progress.module.css";

const SEGMENTS = [
  { key: "new", label: "New", hint: "never reviewed" },
  { key: "learning", label: "Learning", hint: "next review within 3 weeks" },
  { key: "mature", label: "Mature", hint: "next review in 3 weeks or more" },
] as const;

/** All the person's cards in one bar: new (hatched), learning (dotted) and mature (solid). */
export function MaturityBar({ maturity }: { maturity: StudyStats["maturity"] }) {
  const id = useId();
  const summary = maturitySummary(maturity);
  const fill = (key: (typeof SEGMENTS)[number]["key"]) =>
    key === "mature" ? undefined : `url(#${id}-${key})`;
  const widths = SEGMENTS.map(({ key }) => (maturity[key] / Math.max(1, maturity.total)) * 100);
  const starts = widths.map((_, i) => widths.slice(0, i).reduce((sum, w) => sum + w, 0));
  return (
    <figure className={styles.figure}>
      <figcaption className={styles.summary} aria-hidden="true">
        {summary}
      </figcaption>
      {maturity.total > 0 && (
        <svg viewBox="0 0 100 10" role="img" aria-label={summary} className={styles.maturitySvg} preserveAspectRatio="none">
          <defs>
            <pattern id={`${id}-new`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="4" height="4" className={styles.hatchBg} />
              <line x1="0" y1="0" x2="0" y2="4" strokeWidth="1.6" className={styles.hatchLine} />
            </pattern>
            <pattern id={`${id}-learning`} width="3" height="3" patternUnits="userSpaceOnUse">
              <rect width="3" height="3" className={styles.dotBg} />
              <circle cx="1.5" cy="1.5" r="0.8" className={styles.dotFill} />
            </pattern>
          </defs>
          {SEGMENTS.map(({ key }, i) => {
            if (widths[i] === 0) return null;
            return (
              <rect
                key={key}
                x={starts[i]}
                width={widths[i]}
                height="10"
                fill={fill(key)}
                className={key === "mature" ? styles.barCorrect : styles.segment}
              />
            );
          })}
        </svg>
      )}
      <ul className={styles.maturityList}>
        {SEGMENTS.map(({ key, label, hint }) => (
          <li key={key}>
            <svg width="16" height="16" aria-hidden="true">
              <defs>
                <pattern id={`${id}-k-${key}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform={key === "new" ? "rotate(45)" : undefined}>
                  {key === "new" ? (
                    <>
                      <rect width="4" height="4" className={styles.hatchBg} />
                      <line x1="0" y1="0" x2="0" y2="4" strokeWidth="1.6" className={styles.hatchLine} />
                    </>
                  ) : (
                    <>
                      <rect width="4" height="4" className={styles.dotBg} />
                      <circle cx="2" cy="2" r="1" className={styles.dotFill} />
                    </>
                  )}
                </pattern>
              </defs>
              <rect
                width="16"
                height="16"
                fill={key === "mature" ? undefined : `url(#${id}-k-${key})`}
                className={key === "mature" ? styles.barCorrect : styles.segment}
              />
            </svg>
            <span>
              <strong>{label}</strong>: {plural(maturity[key], "card")}{" "}
              <span className={styles.hint}>({hint})</span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
