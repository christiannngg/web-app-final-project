import { api } from "./client";
import type { Deck } from "./decks";

export interface PublicCard {
  front: string;
  back: string;
  hint: string;
}

export interface PublicDeck {
  title: string;
  description: string;
  tags: string[];
  /** A display name, or "A learner". Never an email address. */
  author: string;
  card_count: number;
  cards: PublicCard[];
  updated_at: string;
  viewer: { signed_in: boolean; is_owner: boolean; clone_id: number | null };
}

export const REPORT_REASONS = [
  { value: "spam", label: "Spam or advertising" },
  { value: "inappropriate", label: "Offensive or inappropriate" },
  { value: "copyright", label: "Copied from someone else" },
  { value: "wrong", label: "Wrong or misleading" },
  { value: "other", label: "Something else" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["value"];

export interface Notice {
  id: number;
  kind: string;
  message: string;
  deck: number | null;
  created_at: string;
}

const base = (slug: string) => `/decks/shared/${encodeURIComponent(slug)}/`;

export const sharingApi = {
  /** No login needed. A 404 means the link was never valid, was revoked or was unpublished. */
  get: (slug: string, signal?: AbortSignal) => api.get<PublicDeck>(base(slug), { signal }),
  /** Needs a login. Cloning twice returns the first copy with already_cloned. */
  clone: (slug: string) =>
    api.post<{ deck: Deck; already_cloned: boolean }>(`${base(slug)}clone/`),
  report: (slug: string, input: { reason: ReportReason; details: string }) =>
    api.post<{ reported: true }>(`${base(slug)}report/`, input),
  notices: (signal?: AbortSignal) => api.get<Notice[]>("/notices/", { signal }),
  dismissNotice: (id: number) => api.post<void>(`/notices/${id}/dismiss/`),
};
