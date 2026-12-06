/** Quick checks for the deck form. Django remains the authority on what's accepted. */
export const TITLE_MAX = 100;
export const DESCRIPTION_MAX = 500;

export function titleError(value: string): string | null {
  const text = value.trim();
  if (!text) return "Give your deck a title.";
  if (text.length > TITLE_MAX) return `Use ${TITLE_MAX} characters or fewer.`;
  return null;
}

export function descriptionError(value: string): string | null {
  return value.trim().length > DESCRIPTION_MAX
    ? `Use ${DESCRIPTION_MAX} characters or fewer.`
    : null;
}
