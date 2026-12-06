import type { StudyCard } from "../api";

/** The four buttons. `quality` is the 0 to 5 SM-2 rating each one sends. */
export const RATINGS = [
  { key: "1", label: "Again", quality: 1, meaning: "I didn't know it" },
  { key: "2", label: "Hard", quality: 3, meaning: "I got it, with effort" },
  { key: "3", label: "Good", quality: 4, meaning: "I got it after a pause" },
  { key: "4", label: "Easy", quality: 5, meaning: "I knew it instantly" },
] as const;

export type Rating = (typeof RATINGS)[number];

export const ratingForKey = (key: string): Rating | undefined =>
  RATINGS.find((rating) => rating.key === key);

/** 3 and above is a pass in SM-2 (see backend/apps/study/sm2.py). */
export const isPass = (quality: number) => quality >= 3;

export interface SessionState {
  /** Cards still to answer; the first is on screen. A failed card goes to the back. */
  queue: StudyCard[];
  /** Cards at the start. Repeats of a failed card don't add to this. */
  total: number;
  /** Cards passed at least once this session */
  finished: number;
  answers: number;
  passes: number;
  flipped: boolean;
}

export type SessionAction = { type: "flip" } | { type: "rate"; quality: number };

export const startSession = (cards: StudyCard[]): SessionState => ({
  queue: cards,
  total: cards.length,
  finished: 0,
  answers: 0,
  passes: 0,
  flipped: false,
});

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  const [current, ...rest] = state.queue;
  if (!current) return state;

  if (action.type === "flip") return { ...state, flipped: !state.flipped };

  // Answers only count once the answer side has been seen.
  if (!state.flipped) return state;
  const passed = isPass(action.quality);
  return {
    ...state,
    // A card you didn't know comes back at the end of this session, until you pass it.
    queue: passed ? rest : [...rest, current],
    finished: state.finished + (passed ? 1 : 0),
    answers: state.answers + 1,
    passes: state.passes + (passed ? 1 : 0),
    flipped: false,
  };
}

export const isComplete = (state: SessionState) => state.queue.length === 0;

/** A random id for one answer. */
export function newAnswerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
