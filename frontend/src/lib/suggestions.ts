import type { CardInput } from "../api";

export type Decision = "pending" | "accepted" | "rejected";

export interface Suggestion extends CardInput {
  id: number;
  decision: Decision;
}

export const FRONT_MAX = 1000;
export const BACK_MAX = 1000;
export const HINT_MAX = 200;

export function toSuggestions(cards: CardInput[]): Suggestion[] {
  return cards.map((card, id) => ({ ...card, id, decision: "pending" }));
}

/** Problems with a suggestion the person edited, in plain words. Empty when it can be saved. */
export function suggestionProblems(card: CardInput): { front?: string; back?: string; hint?: string } {
  const problems: { front?: string; back?: string; hint?: string } = {};
  if (!card.front.trim()) problems.front = "Write the front of the card.";
  else if (card.front.length > FRONT_MAX) problems.front = `Keep the front under ${FRONT_MAX} characters.`;
  if (!card.back.trim()) problems.back = "Write the back of the card.";
  else if (card.back.length > BACK_MAX) problems.back = `Keep the back under ${BACK_MAX} characters.`;
  if (card.hint.length > HINT_MAX) problems.hint = `Keep the hint under ${HINT_MAX} characters.`;
  return problems;
}

export function tally(items: Suggestion[]) {
  const count = (d: Decision) => items.filter((s) => s.decision === d).length;
  return { accepted: count("accepted"), rejected: count("rejected"), pending: count("pending") };
}

export function acceptedCards(items: Suggestion[]): CardInput[] {
  return items
    .filter((s) => s.decision === "accepted")
    .map((s) => ({ front: s.front.trim(), back: s.back.trim(), hint: s.hint.trim() }));
}
