import { api } from "./client";

export interface Deck {
  id: number;
  title: string;
  description: string;
  /** The folder's id, or null when the deck is unfiled */
  folder: number | null;
  /** Names, in alphabetical order */
  tags: string[];
  card_count: number;
  /** Sharing: the public link exists only while is_public is true */
  is_public: boolean;
  share_slug: string | null;
  /** An admin unpublished the deck; the owner can't share it until it is restored */
  sharing_locked: boolean;
  sharing_note: string;
  /** "Title by Author" for a clone, otherwise empty */
  attribution: string;
  /** ISO 8601, UTC */
  created_at: string;
  updated_at: string;
}

export interface DeckInput {
  title: string;
  description: string;
  folder: number | null;
  tags: string[];
}

export const decksApi = {
  list: (signal?: AbortSignal) => api.get<Deck[]>("/decks/", { signal }),
  /** A 404 means it doesn't exist or isn't yours: the API doesn't say which. */
  get: (id: number, signal?: AbortSignal) => api.get<Deck>(`/decks/${id}/`, { signal }),
  create: (input: DeckInput) => api.post<Deck>("/decks/", input),
  update: (id: number, input: DeckInput) => api.patch<Deck>(`/decks/${id}/`, input),
  remove: (id: number) => api.delete<void>(`/decks/${id}/`),
  /** Makes the deck public and returns it with its link. */
  share: (id: number) => api.post<Deck>(`/decks/${id}/share/`),
  /** Revokes the link: the old address stops working for good. */
  unshare: (id: number) => api.delete<Deck>(`/decks/${id}/share/`),
};
