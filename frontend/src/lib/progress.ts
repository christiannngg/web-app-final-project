import type { StatsDay, StudyStats } from "../api";

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** 0.8421 -> "84%". A person with no answers yet has no accuracy, shown as a dash. */
export function percent(fraction: number | null): string {
  return fraction === null ? "–" : `${Math.round(fraction * 100)}%`;
}

/** "2026-12-07" -> "Dec 7". Dates are calendar days, so the browser's own timezone is ignored. */
export function formatDay(iso: string, long = false): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(long ? { weekday: "long" } : {}),
    timeZone: "UTC",
  });
}

/** How full the goal ring is, from 0 to 1. A goal of zero cannot happen, but never divide by it. */
export function goalFraction(reviewed: number, goal: number): number {
  if (goal <= 0) return 1;
  return Math.min(1, Math.max(0, reviewed / goal));
}

/** A round number just above the tallest bar, so the axis has tidy ticks. */
export function niceMax(value: number): number {
  if (value <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(value));
  for (const factor of [1, 2, 2.5, 5, 10]) {
    if (factor * step >= value) return factor * step;
  }
  return 10 * step;
}

export interface Bar {
  date: string;
  x: number;
  width: number;
  /** Heights in chart units; the correct part sits at the bottom of the bar */
  correctHeight: number;
  otherHeight: number;
  reviews: number;
}

/** Where each day's bar goes in a chart `plotWidth` wide and `plotHeight` tall. */
export function barLayout(days: StatsDay[], plotWidth: number, plotHeight: number, max: number) {
  const slot = plotWidth / Math.max(1, days.length);
  const width = Math.max(1, slot * 0.7);
  return days.map<Bar>((day, i) => ({
    date: day.date,
    x: i * slot + (slot - width) / 2,
    width,
    correctHeight: (day.correct / max) * plotHeight,
    otherHeight: ((day.reviews - day.correct) / max) * plotHeight,
    reviews: day.reviews,
  }));
}

/** The sentence a screen reader hears for the reviews chart, and everyone reads above it. */
export function reviewsSummary(stats: StudyStats): string {
  const { window: w } = stats;
  if (w.reviews === 0) return `No reviews in the last ${plural(w.days, "day")}.`;
  const best = stats.days.reduce((a, b) => (b.reviews > a.reviews ? b : a));
  return (
    `${plural(w.reviews, "review")} in the last ${plural(w.days, "day")}, on ` +
    `${plural(w.days_studied, "day")}. ${percent(w.accuracy)} were Good or Easy. ` +
    `Busiest day: ${formatDay(best.date)} with ${plural(best.reviews, "review")}.`
  );
}

export function maturitySummary(m: StudyStats["maturity"]): string {
  if (m.total === 0) return "You have no cards yet.";
  return (
    `${plural(m.total, "card")}: ${m.new.toLocaleString("en-US")} new, ` +
    `${m.learning.toLocaleString("en-US")} learning, ${m.mature.toLocaleString("en-US")} mature.`
  );
}

export function streakText(streak: StudyStats["streak"]): string {
  if (streak.current === 0) {
    return streak.longest === 0
      ? "Study today to start a streak."
      : "Study today to start a new streak.";
  }
  const days = plural(streak.current, "day");
  return streak.studied_today ? `${days} in a row.` : `${days} in a row. Study today to keep it.`;
}
