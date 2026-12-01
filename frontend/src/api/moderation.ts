import { api } from "./client";

export interface ModerationSummary {
  users: number;
  admins: number;
}

export const moderationApi = {
  /** Admins only: everyone else gets a 403. */
  summary: (signal?: AbortSignal) => api.get<ModerationSummary>("/moderation/summary/", { signal }),
};
