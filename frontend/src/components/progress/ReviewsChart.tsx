import { useId } from "react";

import type { StudyStats } from "../../api";
import { barLayout, formatDay, niceMax, plural, reviewsSummary } from "../../lib/progress";
import styles from "./Progress.module.css";

const WIDTH = 640;
const HEIGHT = 240;
const MARGIN = { top: 10, right: 8, bottom: 26, left: 40 };
const PLOT_W = WIDTH - MARGIN.left - MARGIN.right;
const PLOT_H = HEIGHT - MARGIN.top - MARGIN.bottom;

/**
 * Reviews per day as bars. Each bar is split into answers rated Good or Easy (solid) and the rest
 * (hatched), so the two read apart without relying on colour. The summary above it and the table
 * below it carry the same numbers for anyone who cannot, or would rather not, read the picture.
 */
export function ReviewsChart({ stats }: { stats: StudyStats }) {
  const hatchId = useId();
  const summary = reviewsSummary(stats);
  const peak = Math.max(...stats.days.map((d) => d.reviews));
  const max = niceMax(peak);
  const bars = barLayout(stats.days, PLOT_W, PLOT_H, max);
  const ticks = [0, max / 2, max];
  const labelAt = [0, Math.floor((stats.days.length - 1) / 2), stats.days.length - 1];

  return (
    <figure className={styles.figure}>
      <figcaption className={styles.summary} aria-hidden="true">
        {summary}
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={summary} className={styles.chart}>
        <defs>
          <pattern id={hatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" className={styles.hatchBg} />
            <line x1="0" y1="0" x2="0" y2="6" strokeWidth="2.5" className={styles.hatchLine} />
          </pattern>
        </defs>
        <g transform={`translate(${MARGIN.left} ${MARGIN.top})`}>
          {ticks.map((tick) => {
            const y = PLOT_H - (tick / max) * PLOT_H;
            return (
              <g key={tick}>
                <line x1="0" x2={PLOT_W} y1={y} y2={y} className={styles.grid} />
                <text x="-6" y={y + 4} textAnchor="end" className={styles.axisText}>
                  {tick}
                </text>
              </g>
            );
          })}
          {bars.map((bar) => (
            <g key={bar.date} transform={`translate(${bar.x} 0)`}>
              {bar.otherHeight > 0 && (
                <rect
                  x="0"
                  width={bar.width}
                  y={PLOT_H - bar.correctHeight - bar.otherHeight}
                  height={bar.otherHeight}
                  fill={`url(#${hatchId})`}
                  className={styles.barOther}
                />
              )}
              {bar.correctHeight > 0 && (
                <rect
                  x="0"
                  width={bar.width}
                  y={PLOT_H - bar.correctHeight}
                  height={bar.correctHeight}
                  className={styles.barCorrect}
                />
              )}
            </g>
          ))}
          {labelAt.map((index, position) => (
            <text
              key={index}
              x={bars[index].x + bars[index].width / 2}
              y={PLOT_H + 18}
              textAnchor={position === 0 ? "start" : position === 2 ? "end" : "middle"}
              className={styles.axisText}
            >
              {formatDay(stats.days[index].date)}
            </text>
          ))}
        </g>
      </svg>
      <ul className={styles.legend} aria-label="Chart key">
        <li>
          <svg width="16" height="16" aria-hidden="true">
            <rect width="16" height="16" className={styles.barCorrect} />
          </svg>
          Good or Easy
        </li>
        <li>
          <svg width="16" height="16" aria-hidden="true">
            <rect width="16" height="16" fill={`url(#${hatchId})`} className={styles.barOther} />
          </svg>
          Again or Hard
        </li>
      </ul>
      <details className={styles.details}>
        <summary>Show the numbers as a table</summary>
        <table className={styles.table}>
          <caption className="visually-hidden">Reviews each day</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Reviews</th>
              <th scope="col">Good or Easy</th>
            </tr>
          </thead>
          <tbody>
            {[...stats.days].reverse().map((day) => (
              <tr key={day.date}>
                <th scope="row">{formatDay(day.date, true)}</th>
                <td>{plural(day.reviews, "review")}</td>
                <td>{day.correct}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
