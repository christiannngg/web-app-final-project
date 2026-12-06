import { api } from "./client";

export interface Card {
  id: number;
  front: string;
  back: string;
  hint: string;
  created_at: string;
  updated_at: string;
}

export interface CardInput {
  front: string;
  back: string;
  hint: string;
}

const base = (deckId: number) => `/decks/${deckId}/cards/`;

export const cardsApi = {
  /** In deck order */
  list: (deckId: number, signal?: AbortSignal) => api.get<Card[]>(base(deckId), { signal }),
  create: (deckId: number, input: CardInput) => api.post<Card>(base(deckId), input),
  /** All are saved, or none. Returns the new cards, which go to the end of the deck. */
  createMany: (deckId: number, cards: CardInput[]) =>
    api.post<Card[]>(`${base(deckId)}bulk/`, { cards }),
  update: (deckId: number, id: number, input: CardInput) =>
    api.patch<Card>(`${base(deckId)}${id}/`, input),
  remove: (deckId: number, id: number) => api.delete<void>(`${base(deckId)}${id}/`),
  /** `ids` is every card in the deck, in the new order */
  reorder: (deckId: number, ids: number[]) => api.put<void>(`${base(deckId)}order/`, { ids }),
};
