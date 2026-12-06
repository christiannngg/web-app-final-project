import { api } from "./client";
import type { Deck } from "./decks";

export type DueStatus = "due" | "new" | "later";
export const DUE_STATUSES: readonly DueStatus[] = ["due", "new", "later"];

export interface SearchFilters {
  /** Words, all of which must match */
  q?: string;
  /** One tag name, exactly */
  tag?: string;
  /** A folder id, or "none" for decks that aren't in one */
  folder?: string;
  due?: DueStatus;
}

export interface Page<T> {
  count: number;
  page: number;
  pages: number;
  page_size: number;
  results: T[];
}

export interface CardHit {
  id: number;
  deck: number;
  deck_title: string;
  front: string;
  back: string;
  hint: string;
  /** new: never studied; due: due today or overdue; later: studied, due after today */
  status: DueStatus;
  due_at: string | null;
}

function query(filters: SearchFilters, page: number): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.tag) params.set("tag", filters.tag);
  if (filters.folder) params.set("folder", filters.folder);
  if (filters.due) params.set("due", filters.due);
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const searchApi = {
  decks: (filters: SearchFilters, page: number, signal?: AbortSignal) =>
    api.get<Page<Deck>>(`/search/decks/${query(filters, page)}`, { signal }),
  cards: (filters: SearchFilters, page: number, signal?: AbortSignal) =>
    api.get<Page<CardHit>>(`/search/cards/${query(filters, page)}`, { signal }),
};
