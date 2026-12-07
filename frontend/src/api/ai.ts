import { api } from "./client";
import type { CardInput } from "./cards";

export interface AiStatus {
  available: boolean;
  daily_quota: number;
  remaining_today: number;
  max_input_chars: number;
  min_input_chars: number;
  max_cards: number;
}

export interface AiResult {
  cards: CardInput[];
  remaining_today: number;
  daily_quota: number;
}

export const aiApi = {
  status: (signal?: AbortSignal) => api.get<AiStatus>("/ai/status/", { signal }),
  /** Suggestions only: nothing is saved. Pass a signal so the person can cancel. */
  generate: (notes: string, count: number, signal?: AbortSignal) =>
    api.post<AiResult>("/ai/cards/", { notes, count }, { signal }),
};
