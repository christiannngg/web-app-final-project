/** Quick checks for cards. Django remains the authority on what's accepted. */
import type { CardInput } from "../api";

export const SIDE_MAX = 1000;
export const HINT_MAX = 200;
export const CARDS_MAX = 500;

export function sideError(value: string, side: "front" | "back"): string | null {
  const text = value.trim();
  if (!text) return `Write the ${side} of the card.`;
  if (text.length > SIDE_MAX) return `Use ${SIDE_MAX} characters or fewer.`;
  return null;
}

export function hintError(value: string): string | null {
  return value.trim().length > HINT_MAX ? `Use ${HINT_MAX} characters or fewer.` : null;
}

export interface BulkResult {
  cards: CardInput[];
  /** One message per line that can't become a card, with its line number */
  errors: string[];
}

/**
 * One card per line: `front | back | hint`, the hint being optional. A line with a tab in it is
 * split on tabs instead, so rows pasted from a spreadsheet work and may contain "|".
 */
export function parseBulk(text: string): BulkResult {
  const cards: CardInput[] = [];
  const errors: string[] = [];
  text.split(/\r\n|\r|\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const parts = line.split(line.includes("\t") ? "\t" : "|").map((part) => part.trim());
    const [front = "", back = "", hint = ""] = parts;
    const problem =
      parts.length < 2
        ? "Separate the front and back with | or a tab."
        : parts.length > 3
          ? "Too many parts. Use front | back | hint."
          : (sideError(front, "front") ?? sideError(back, "back") ?? hintError(hint));
    if (problem) errors.push(`Line ${index + 1}: ${problem}`);
    else cards.push({ front, back, hint });
  });
  return { cards, errors };
}
