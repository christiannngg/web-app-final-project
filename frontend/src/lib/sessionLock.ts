const LOCK_NAME = "flashcards-session";

let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs one session-changing call at a time, across every tab where the browser supports it.
 * Refresh tokens are single-use, so two tabs refreshing at once would log one of them out, and a
 * slow refresh finishing after a logout would sign the user back in.
 */
export function withSessionLock<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request(LOCK_NAME, task) as Promise<T>;
  }
  // Older browsers: at least keep the calls in this tab in order.
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
}
