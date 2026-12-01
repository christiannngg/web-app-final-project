/** Quick checks before calling the API. Django remains the authority on what's accepted. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export function emailError(email: string): string | null {
  if (!email.trim()) return "Enter your email address.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
    return "Enter a valid email address, like name@example.com.";
  return null;
}

export function newPasswordError(password: string): string | null {
  if (!password) return "Choose a password.";
  if (password.length < PASSWORD_MIN_LENGTH)
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (password.length > PASSWORD_MAX_LENGTH)
    return `Use no more than ${PASSWORD_MAX_LENGTH} characters.`;
  return null;
}

/** Builds a field-error object from checks, leaving out the fields that passed. */
export function collectErrors(checks: Record<string, string | null>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(checks).flatMap(([field, message]) => (message ? [[field, [message]]] : [])),
  );
}
