/** Friendly, plain-language messages for each HTTP status (shown to users, never raw errors). */
const FRIENDLY: Record<number, string> = {
  400: "Some of the information you entered isn't valid. Please check it and try again.",
  401: "Your session has expired or you're not logged in. Please log in to continue.",
  403: "You don't have permission to do that.",
  404: "We couldn't find what you were looking for.",
  413: "That file is too large. Choose a smaller one.",
  429: "You're doing that too quickly. Please wait a moment and try again.",
  500: "Something went wrong on our side. Please try again in a moment.",
};

/** More specific than the status alone (codes come from the API's error body). */
const BY_CODE: Record<string, string> = {
  invalid_credentials: "That email or password isn't right. Please try again.",
  session_expired: "Your session has expired. Please log in again.",
  ai_timeout: "The AI took too long to answer. Try again with fewer notes.",
  ai_unavailable:
    "The AI service isn't available right now. You can still add cards by hand or paste question and answer pairs with Bulk add.",
  ai_bad_output: "The AI's answer couldn't be used. Try again, or shorten your notes.",
  ai_quota: "You've used today's AI generations. They reset tomorrow.",
  sharing_locked: "An admin unpublished this deck, so it can't be shared right now.",
  already_resolved: "Someone already dealt with this report. Refresh to see the latest.",
};

export const NETWORK_MESSAGE =
  "We couldn't reach the server. Check your internet connection and try again.";

export function friendlyMessage(status: number): string {
  if (FRIENDLY[status]) return FRIENDLY[status];
  if (status >= 500) return FRIENDLY[500];
  if (status >= 400) return "That request couldn't be completed. Please try again.";
  return "Something unexpected happened. Please try again.";
}

/** field name -> list of messages, as returned by DRF for 400 responses */
export type FieldErrors = Record<string, string[]>;

export class ApiError extends Error {
  readonly status: number; // 0 = network failure / no response
  readonly code: string;
  readonly fields?: FieldErrors;

  constructor(status: number, code = "error", fields?: FieldErrors, message?: string) {
    super(message ?? BY_CODE[code] ?? (status === 0 ? NETWORK_MESSAGE : friendlyMessage(status)));
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** The server's own sentence for a 400 (such as "You've already reported this deck."), if any. */
export function serverMessage(error: unknown): string | null {
  if (!isApiError(error) || error.status !== 400) return null;
  const all = Object.values(error.fields ?? {}).flat();
  return all.length > 0 ? all.join(" ") : null;
}

/** Message safe to show in a toast for any thrown value. */
export function getErrorMessage(error: unknown): string {
  if (isApiError(error)) return error.message;
  return "Something unexpected happened. Please try again.";
}
