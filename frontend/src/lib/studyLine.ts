import type { Deck, StudySummary } from "../api";

/** "3 due · 5 new", or "Caught up". Nothing for a deck with no cards, or when counts are missing. */
export function studyLine(deck: Deck, summary: StudySummary | null): string | null {
  if (!summary || deck.card_count === 0) return null;
  const counts = summary.decks.find((d) => d.deck === deck.id);
  const due = counts?.due ?? 0;
  const fresh = counts?.new ?? 0;
  if (due === 0 && fresh === 0) return "Caught up";
  return [due > 0 ? `${due} due` : null, fresh > 0 ? `${fresh} new` : null]
    .filter(Boolean)
    .join(" · ");
}
