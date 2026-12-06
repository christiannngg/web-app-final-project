import { useCallback } from "react";
import { Link } from "react-router-dom";

import { studyApi } from "../../api";
import { streakText } from "../../lib/progress";
import { useLoad } from "../../lib/useLoad";
import { GoalRing } from "./GoalRing";
import styles from "./Progress.module.css";

/**
 * Today's goal and the streak, small, for the home page. If the numbers can't be fetched it shows
 * nothing: the home page does not need them to be useful.
 */
export function ProgressGlance() {
  const fetcher = useCallback((signal: AbortSignal) => studyApi.stats(7, signal), []);
  const { state } = useLoad(fetcher);
  if (state === null || "error" in state) return null;
  const { goal, streak } = state.data;
  return (
    <section className={styles.glance} aria-label="Today's progress">
      <GoalRing reviewed={goal.reviewed_today} goal={goal.daily_goal} compact />
      <div className={styles.glanceText}>
        <p>
          <strong>
            {goal.met
              ? "You've met today's goal."
              : `${goal.daily_goal - goal.reviewed_today} to go for today's goal.`}
          </strong>
        </p>
        <p>{streakText(streak)}</p>
        <p>
          <Link to="/progress">See your progress</Link>
        </p>
      </div>
    </section>
  );
}
