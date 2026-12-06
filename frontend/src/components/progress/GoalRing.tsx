import { goalFraction, plural } from "../../lib/progress";
import styles from "./Progress.module.css";

interface GoalRingProps {
  reviewed: number;
  goal: number;
  /** A smaller ring for the home page */
  compact?: boolean;
}

const RADIUS = 42;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** How far through today's goal the person is. The numbers are in the middle, not only the arc. */
export function GoalRing({ reviewed, goal, compact = false }: GoalRingProps) {
  const fraction = goalFraction(reviewed, goal);
  const met = reviewed >= goal;
  const label = met
    ? `Daily goal met: ${plural(reviewed, "card")} reviewed today, goal ${goal}.`
    : `${reviewed} of ${plural(goal, "card")} reviewed today.`;
  return (
    <div className={`${styles.ring} ${compact ? styles.ringCompact : ""}`}>
      <svg viewBox="0 0 100 100" role="img" aria-label={label} className={styles.ringSvg}>
        <circle cx="50" cy="50" r={RADIUS} className={styles.ringTrack} />
        <circle
          cx="50"
          cy="50"
          r={RADIUS}
          className={`${styles.ringArc} ${met ? styles.ringArcMet : ""}`}
          strokeDasharray={`${fraction * CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          transform="rotate(-90 50 50)"
        />
        <text x="50" y="49" textAnchor="middle" className={styles.ringValue}>
          {reviewed}
        </text>
        <text x="50" y="65" textAnchor="middle" className={styles.ringGoal}>
          {met ? "goal met" : `of ${goal}`}
        </text>
      </svg>
    </div>
  );
}
