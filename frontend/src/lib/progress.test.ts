import { describe, expect, it } from "vitest";

import type { StudyStats } from "../api";
import {
  barLayout,
  formatDay,
  goalFraction,
  maturitySummary,
  niceMax,
  percent,
  plural,
  reviewsSummary,
  streakText,
} from "./progress";

const stats = (over: Partial<StudyStats> = {}): StudyStats => ({
  timezone: "UTC",
  today: "2026-12-07",
  days: [
    { date: "2026-12-05", reviews: 4, correct: 3 },
    { date: "2026-12-06", reviews: 10, correct: 8 },
    { date: "2026-12-07", reviews: 0, correct: 0 },
  ],
  window: { days: 3, reviews: 14, correct: 11, accuracy: 0.7857, days_studied: 2 },
  all_time: { reviews: 14, correct: 11, accuracy: 0.7857, days_studied: 2 },
  streak: { current: 2, longest: 2, studied_today: false },
  maturity: { new: 5, learning: 3, mature: 1, total: 9 },
  goal: { daily_goal: 20, reviewed_today: 0, met: false },
  has_reviews: true,
  ...over,
});

describe("formatting", () => {
  it("pluralises and groups thousands", () => {
    expect(plural(1, "review")).toBe("1 review");
    expect(plural(0, "day")).toBe("0 days");
    expect(plural(1234, "card")).toBe("1,234 cards");
  });
  it("shows a dash when there is no accuracy yet", () => {
    expect(percent(null)).toBe("–");
    expect(percent(0.7857)).toBe("79%");
    expect(percent(0)).toBe("0%");
  });
  it("names a calendar day the same wherever the browser is", () => {
    expect(formatDay("2026-12-07")).toBe("Dec 7");
    expect(formatDay("2026-12-07", true)).toContain("Monday");
  });
});

describe("goalFraction", () => {
  it("is capped at full and floored at empty", () => {
    expect(goalFraction(5, 20)).toBe(0.25);
    expect(goalFraction(40, 20)).toBe(1);
    expect(goalFraction(-1, 20)).toBe(0);
    expect(goalFraction(3, 0)).toBe(1);
  });
});

describe("niceMax", () => {
  it.each([
    [0, 4],
    [3, 4],
    [7, 10],
    [11, 20],
    [21, 25],
    [26, 50],
    [51, 100],
    [100, 100],
    [101, 200],
  ])("rounds %s up to %s", (value, expected) => {
    expect(niceMax(value)).toBe(expected);
  });
});

describe("barLayout", () => {
  it("scales the correct and other parts of each bar and spaces the days evenly", () => {
    const bars = barLayout(stats().days, 300, 100, 10);
    expect(bars).toHaveLength(3);
    expect(bars[1].correctHeight).toBe(80);
    expect(bars[1].otherHeight).toBe(20);
    expect(bars[2].correctHeight + bars[2].otherHeight).toBe(0);
    expect(bars[0].x).toBeLessThan(bars[1].x);
    expect(bars[0].width).toBeGreaterThan(0);
    expect(bars[2].x + bars[2].width).toBeLessThanOrEqual(300);
  });
});

describe("summaries", () => {
  it("describes the chart in words, including the busiest day", () => {
    expect(reviewsSummary(stats())).toBe(
      "14 reviews in the last 3 days, on 2 days. 79% were Good or Easy. " +
        "Busiest day: Dec 6 with 10 reviews.",
    );
  });
  it("says so when nothing was reviewed", () => {
    const empty = stats({ window: { days: 30, reviews: 0, correct: 0, accuracy: null, days_studied: 0 } });
    expect(reviewsSummary(empty)).toBe("No reviews in the last 30 days.");
  });
  it("describes cards by maturity", () => {
    expect(maturitySummary(stats().maturity)).toBe("9 cards: 5 new, 3 learning, 1 mature.");
    expect(maturitySummary({ new: 0, learning: 0, mature: 0, total: 0 })).toBe("You have no cards yet.");
  });
  it("encourages without nagging", () => {
    expect(streakText({ current: 0, longest: 0, studied_today: false })).toBe(
      "Study today to start a streak.",
    );
    expect(streakText({ current: 0, longest: 4, studied_today: false })).toBe(
      "Study today to start a new streak.",
    );
    expect(streakText({ current: 3, longest: 3, studied_today: true })).toBe("3 days in a row.");
    expect(streakText({ current: 1, longest: 3, studied_today: false })).toBe(
      "1 day in a row. Study today to keep it.",
    );
  });
});
