import { api } from "./client";
import type { PublicCard, ReportReason } from "./sharing";

export interface ModerationSummary {
  users: number;
  admins: number;
}

export type ReportStatus = "open" | "dismissed" | "actioned";

export interface ReportRow {
  id: number;
  reason: ReportReason;
  reason_label: string;
  details: string;
  status: ReportStatus;
  created_at: string;
  reporter: string;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_note: string;
  deck: {
    id: number;
    title: string;
    owner: string;
    is_public: boolean;
    sharing_locked: boolean;
    card_count: number | null;
  };
}

export interface ReportDetail extends ReportRow {
  cards: PublicCard[];
  other_open_reports: number;
}

export interface ReportList {
  total: number;
  reports: ReportRow[];
}

export const moderationApi = {
  /** Admins only: everyone else gets a 403. */
  summary: (signal?: AbortSignal) => api.get<ModerationSummary>("/moderation/summary/", { signal }),
  reports: (status: "open" | "resolved" | "all", signal?: AbortSignal) =>
    api.get<ReportList>(`/moderation/reports/?status=${status}`, { signal }),
  report: (id: number, signal?: AbortSignal) =>
    api.get<ReportDetail>(`/moderation/reports/${id}/`, { signal }),
  dismiss: (id: number, note: string) =>
    api.post<ReportRow>(`/moderation/reports/${id}/dismiss/`, { note }),
  /** Takes the deck down and locks sharing. The note is shown to the owner. */
  unpublish: (id: number, note: string) =>
    api.post<ReportRow>(`/moderation/reports/${id}/unpublish/`, { note }),
  restore: (id: number) => api.post<ReportRow>(`/moderation/reports/${id}/restore/`),
};
