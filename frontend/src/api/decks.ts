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
};
