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

export const FOLDER_NAME_MAX = 50;
export const TAG_MAX = 30;
export const TAGS_MAX = 10;

export function folderNameError(value: string): string | null {
  const text = value.trim();
  if (!text) return "Give your folder a name.";
  if (text.length > FOLDER_NAME_MAX) return `Use ${FOLDER_NAME_MAX} characters or fewer.`;
  return null;
}

/**
 * Adds typed text (one tag, or several separated by commas) to a list of tags. Blank pieces are
 * dropped and a tag that is already there, in any capitalisation, isn't added twice.
 */
export function addTags(tags: readonly string[], text: string): string[] {
  const next = [...tags];
  for (const piece of text.split(",")) {
    const tag = piece.trim().replace(/\s+/g, " ");
    if (tag && !next.some((t) => t.toLowerCase() === tag.toLowerCase())) next.push(tag);
  }
  return next;
}

export function tagsError(tags: readonly string[]): string | null {
  if (tags.some((t) => t.length > TAG_MAX)) return `Tags can be up to ${TAG_MAX} characters.`;
  if (tags.length > TAGS_MAX) return `A deck can have up to ${TAGS_MAX} tags.`;
  return null;
}
