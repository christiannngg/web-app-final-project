import { useCallback, useState } from "react";

import { studyApi, type StudyStats } from "../api";
import { GoalRing } from "../components/progress/GoalRing";
import { MaturityBar } from "../components/progress/MaturityBar";
import styles from "../components/progress/Progress.module.css";
import { ReviewsChart } from "../components/progress/ReviewsChart";
import { Button } from "../components/ui/Button";
import { LinkButton } from "../components/ui/LinkButton";
import { SelectField } from "../components/ui/SelectField";
import { Skeleton } from "../components/ui/Skeleton";
import { percent, plural, streakText } from "../lib/progress";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";

const RANGES = { "7 days": 7, "30 days": 30, "90 days": 90 } as const;
type RangeLabel = keyof typeof RANGES;

export function Progress() {
  useDocumentTitle("Progress");
  const [range, setRange] = useState<RangeLabel>("30 days");
  const days = RANGES[range];
  const fetcher = useCallback((signal: AbortSignal) => studyApi.stats(days, signal), [days]);
  const { state, retry } = useLoad(fetcher);

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1>Progress</h1>
        <div className={styles.range}>
          <SelectField
            label="Show the last"
            value={range}
            options={Object.keys(RANGES)}
            onChange={(event) => setRange(event.target.value as RangeLabel)}
          />
        </div>
      </div>

      {state === null && (
        <Skeleton lines={8} label="Loading your progress" />
      )}
      {state !== null && "error" in state && (
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
      {state !== null && "data" in state && <Dashboard stats={state.data} />}
    </div>
  );
}

function Dashboard({ stats }: { stats: StudyStats }) {
  if (!stats.has_reviews) {
    return (
      <>
        <section className={styles.empty} aria-label="No reviews yet">
          <h2>Nothing to chart yet</h2>
          <p>
            Your streak, accuracy and charts appear here once you've reviewed some cards. Your daily
            goal is {plural(stats.goal.daily_goal, "card")}.
          </p>
          <LinkButton to="/study">Start studying</LinkButton>
        </section>
        <GoalPanel stats={stats} />
      </>
    );
  }
  const { window: w, all_time: all, streak } = stats;
  return (
    <>
      <GoalPanel stats={stats} />
      <ul className={styles.tiles} aria-label="Summary">
        <Tile label="Current streak" value={plural(streak.current, "day")} note={streakText(streak)} />
        <Tile label="Longest streak" value={plural(streak.longest, "day")} />
        <Tile
          label={`Accuracy, last ${w.days} days`}
          value={percent(w.accuracy)}
          note="Answers rated Good or Easy"
        />
        <Tile
          label="All time"
          value={plural(all.reviews, "review")}
          note={`${plural(all.days_studied, "day")} studied · ${percent(all.accuracy)} accuracy`}
        />
      </ul>
      <section className={styles.panel} aria-labelledby="reviews-heading">
        <h2 id="reviews-heading">Reviews per day</h2>
        <ReviewsChart stats={stats} />
      </section>
      <section className={styles.panel} aria-labelledby="maturity-heading">
        <h2 id="maturity-heading">Your cards</h2>
        <MaturityBar maturity={stats.maturity} />
      </section>
    </>
  );
}

function GoalPanel({ stats }: { stats: StudyStats }) {
  const { goal } = stats;
  const left = Math.max(0, goal.daily_goal - goal.reviewed_today);
  return (
    <section className={styles.panel} aria-labelledby="goal-heading">
      <h2 id="goal-heading">Today's goal</h2>
      <div className={styles.goalRow}>
        <GoalRing reviewed={goal.reviewed_today} goal={goal.daily_goal} />
        <div className={styles.goalText}>
          <p>
            <strong>
              {goal.met
                ? "Goal met. Well done."
                : `${plural(left, "card")} to go.`}
            </strong>
          </p>
          <p>
            {plural(goal.reviewed_today, "answer")} today. Your goal is{" "}
            {plural(goal.daily_goal, "card")} a day; you can change it in your account settings.
          </p>
          <p>{streakText(stats.streak)}</p>
        </div>
      </div>
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <li className={styles.tile}>
      <p className={styles.tileLabel}>{label}</p>
      <p className={styles.tileValue}>{value}</p>
      {note && <p className={styles.tileNote}>{note}</p>}
    </li>
  );
}
