/** Quick checks for the account forms. Django remains the authority on what's accepted. */
export const DISPLAY_NAME_MAX = 50;
export const GOAL_MIN = 1;
export const GOAL_MAX = 500;

export const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PICTURE_MAX_BYTES = 2 * 1024 * 1024;

export function goalError(value: string): string | null {
  const text = value.trim();
  if (!text) return "Enter how many cards you want to study each day.";
  if (!/^\d+$/.test(text) || Number(text) < GOAL_MIN || Number(text) > GOAL_MAX)
    return `Enter a whole number from ${GOAL_MIN} to ${GOAL_MAX}.`;
  return null;
}

/** The first thing wrong with a picture, found before spending an upload on it. */
export function pictureProblem(file: File): string | null {
  if (!PICTURE_TYPES.includes(file.type)) return "Use a JPEG, PNG or WebP picture.";
  if (file.size > PICTURE_MAX_BYTES)
    return "That picture is larger than 2 MB. Choose a smaller one.";
  return null;
}

/** "6:00 PM" for 18. The reminder hour is a whole hour on the person's own clock. */
export function hourLabel(hour: number): string {
  return `${hour % 12 || 12}:00 ${hour < 12 ? "AM" : "PM"}`;
}
export const HOUR_LABELS = Array.from({ length: 24 }, (_, hour) => hourLabel(hour));

export function hourFromLabel(label: string): number {
  const hour = HOUR_LABELS.indexOf(label);
  return hour === -1 ? 18 : hour;
}
