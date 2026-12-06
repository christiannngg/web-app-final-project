import { api } from "./client";

export interface StudyCard {
  id: number;
  deck: number;
  deck_title: string;
  front: string;
  back: string;
  hint: string;
  /** Never reviewed before */
  is_new: boolean;
  /** ISO 8601, UTC. Null for a new card. */
  due_at: string | null;
}

export interface StudyQueue {
  /** Cards that are due, then new ones: the order to study them in */
  cards: StudyCard[];
  counts: {
    /** Every card due today, even if `cards` was cut short by the limit */
    due: number;
    /** New cards that may still be started today */
    new: number;
    total_cards: number;
    new_introduced_today: number;
    new_per_day: number;
  };
  /** When there is something to study again, if there is nothing now. ISO 8601, UTC. */
  next_due_at: string | null;
  /** The person's own timezone, an IANA name */
  timezone: string;
}

export interface ReviewInput {
  card: number;
  /** 0 to 5 (SM-2). The buttons send 1, 3, 4 and 5. */
  quality: number;
  /** One per answer, made in the browser. Sending it again never schedules the card twice. */
  client_id: string;
}

export interface ReviewResult {
  card: number;
  quality: number;
  ease: number;
  interval_days: number;
  repetitions: number;
  due_at: string;
  /** True when the server had already saved this answer */
  replayed: boolean;
}

export interface StudySummary {
  due: number;
  new: number;
  decks: { deck: number; due: number; new: number }[];
}

export interface StatsDay {
  /** A calendar day in the person's own timezone, YYYY-MM-DD */
  date: string;
  reviews: number;
  /** Answers rated Good or Easy */
  correct: number;
}

export interface StudyStats {
  timezone: string;
  /** The person's "today", YYYY-MM-DD */
  today: string;
  /** One entry per day, oldest first, ending today. Days without reviews are present with 0. */
  days: StatsDay[];
  window: {
    days: number;
    reviews: number;
    correct: number;
    /** 0 to 1, or null when there are no reviews in the window */
    accuracy: number | null;
    days_studied: number;
  };
  all_time: { reviews: number; correct: number; accuracy: number | null; days_studied: number };
  streak: { current: number; longest: number; studied_today: boolean };
  maturity: { new: number; learning: number; mature: number; total: number };
  goal: { daily_goal: number; reviewed_today: number; met: boolean };
  has_reviews: boolean;
}

export const studyApi = {
  due: (options: { deck?: number; limit?: number } = {}, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (options.deck !== undefined) query.set("deck", String(options.deck));
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    const text = query.toString();
    return api.get<StudyQueue>(`/study/due/${text ? `?${text}` : ""}`, { signal });
  },
  review: (input: ReviewInput) => api.post<ReviewResult>("/study/review/", input),
  stats: (days: number | undefined, signal?: AbortSignal) =>
    api.get<StudyStats>(`/study/stats/${days === undefined ? "" : `?days=${days}`}`, { signal }),
  summary: (signal?: AbortSignal) => api.get<StudySummary>("/study/summary/", { signal }),
};
