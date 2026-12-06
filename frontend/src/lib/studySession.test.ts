import { describe, expect, it } from "vitest";

import type { StudyCard } from "../api";
import {
  RATINGS,
  isComplete,
  isPass,
  newAnswerId,
  ratingForKey,
  sessionReducer,
  startSession,
  type SessionState,
} from "./studySession";
import { comeBackText } from "./studyTime";

const card = (id: number): StudyCard => ({
  id,
  deck: 1,
  deck_title: "Deck",
  front: `front ${id}`,
  back: `back ${id}`,
  hint: "",
  is_new: true,
  due_at: null,
});

const rate = (state: SessionState, quality: number) =>
  sessionReducer(sessionReducer(state, { type: "flip" }), { type: "rate", quality });

describe("ratings", () => {
  it("maps the four buttons to SM-2 qualities 1, 3, 4 and 5", () => {
    expect(RATINGS.map((r) => [r.key, r.label, r.quality])).toEqual([
      ["1", "Again", 1],
      ["2", "Hard", 3],
      ["3", "Good", 4],
      ["4", "Easy", 5],
    ]);
  });

  it("finds a rating by key and ignores other keys", () => {
    expect(ratingForKey("3")?.label).toBe("Good");
    expect(ratingForKey("5")).toBeUndefined();
    expect(ratingForKey("a")).toBeUndefined();
  });

  it("treats 3 and above as a pass, as the server does", () => {
    expect([0, 1, 2, 3, 4, 5].map(isPass)).toEqual([false, false, false, true, true, true]);
  });
});

describe("session", () => {
  it("starts on the first card, unflipped, with nothing done", () => {
    const state = startSession([card(1), card(2)]);
    expect(state).toMatchObject({ total: 2, finished: 0, answers: 0, passes: 0, flipped: false });
    expect(state.queue.map((c) => c.id)).toEqual([1, 2]);
  });

  it("flips back and forth", () => {
    const flipped = sessionReducer(startSession([card(1)]), { type: "flip" });
    expect(flipped.flipped).toBe(true);
    expect(sessionReducer(flipped, { type: "flip" }).flipped).toBe(false);
  });

  it("ignores a rating until the answer has been seen", () => {
    const state = startSession([card(1)]);
    expect(sessionReducer(state, { type: "rate", quality: 4 })).toBe(state);
  });

  it("moves on after a pass, and counts it", () => {
    const next = rate(startSession([card(1), card(2)]), 4);
    expect(next.queue.map((c) => c.id)).toEqual([2]);
    expect(next).toMatchObject({ finished: 1, answers: 1, passes: 1, flipped: false });
  });

  it("sends a failed card to the back of the queue, without finishing it", () => {
    const next = rate(startSession([card(1), card(2), card(3)]), 1);
    expect(next.queue.map((c) => c.id)).toEqual([2, 3, 1]);
    expect(next).toMatchObject({ total: 3, finished: 0, answers: 1, passes: 0 });
  });

  it("finishes a failed card only when it is finally passed", () => {
    let state = startSession([card(1), card(2)]);
    state = rate(state, 1); // card 1: again
    state = rate(state, 5); // card 2: easy
    expect(state.queue.map((c) => c.id)).toEqual([1]);
    expect(state.finished).toBe(1);
    state = rate(state, 3); // card 1: hard, a pass
    expect(isComplete(state)).toBe(true);
    expect(state).toMatchObject({ total: 2, finished: 2, answers: 3, passes: 2 });
  });

  it("does nothing once the queue is empty", () => {
    const done = rate(startSession([card(1)]), 4);
    expect(sessionReducer(done, { type: "flip" })).toBe(done);
  });
});

describe("newAnswerId", () => {
  it("makes a different version 4 UUID each time", () => {
    const a = newAnswerId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newAnswerId()).not.toBe(a);
  });
});

describe("comeBackText", () => {
  const now = new Date("2026-12-07T20:00:00Z"); // noon on Dec 7 in Los Angeles
  const zone = "America/Los_Angeles";

  it("says tomorrow, with the time in the person's timezone", () => {
    expect(comeBackText("2026-12-08T08:00:00Z", zone, now)).toMatch(/^tomorrow at 12:00\sAM$/);
  });

  it("says today for a time later today", () => {
    expect(comeBackText("2026-12-08T03:00:00Z", zone, now)).toMatch(/^today at 7:00\sPM$/);
  });

  it("names the day further out", () => {
    expect(comeBackText("2026-12-12T08:00:00Z", zone, now)).toMatch(/^Sat, Dec 12 at 12:00\sAM$/);
  });

  it("falls back to this device's timezone for a name it doesn't know", () => {
    expect(comeBackText("2026-12-12T08:00:00Z", "Not/AZone", now)).toMatch(/ at \d/);
  });

  it("copes with a date it can't read", () => {
    expect(comeBackText("nonsense", zone, now)).toBe("later");
  });
});
