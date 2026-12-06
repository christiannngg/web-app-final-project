import { useCallback, useEffect, useRef, useState } from "react";

import { getErrorMessage, isApiError, studyApi, type ReviewInput } from "../api";
import { toast } from "../stores/toastStore";

/** Worth trying again: no connection, too many requests, a server problem, or a session to renew. */
function canRetry(err: unknown): boolean {
  if (!isApiError(err)) return true;
  return err.status === 0 || err.status === 401 || err.status === 429 || err.status >= 500;
}

/**
 * Sends answers to the server one at a time, in the order they were given.
 *
 * An answer is only dropped once the server has saved it, or has said it never can (the card was
 * deleted, say). If the connection fails it waits in the queue, `failure` says why, and `retry`
 * (or the browser coming back online) sends it again. Each answer keeps its `client_id`, so an
 * answer that did reach the server but whose reply was lost is never counted twice.
 */
export function useRatingSender() {
  const waiting = useRef<ReviewInput[]>([]);
  const busy = useRef(false);
  const [pending, setPending] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);

  const drain = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setFailure(null);
    try {
      while (waiting.current.length > 0) {
        try {
          await studyApi.review(waiting.current[0]);
          waiting.current.shift();
        } catch (err) {
          if (canRetry(err)) {
            setFailure(getErrorMessage(err));
            return;
          }
          waiting.current.shift();
          toast.error(`One of your answers couldn't be saved. ${getErrorMessage(err)}`);
        }
        setPending(waiting.current.length);
      }
    } finally {
      busy.current = false;
      setPending(waiting.current.length);
    }
  }, []);

  const send = useCallback(
    (input: ReviewInput) => {
      waiting.current.push(input);
      setPending(waiting.current.length);
      void drain();
    },
    [drain],
  );

  // Try again by itself when the connection comes back.
  useEffect(() => {
    const online = () => {
      if (waiting.current.length > 0) void drain();
    };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [drain]);

  // Closing the tab with unsaved answers asks first.
  useEffect(() => {
    if (pending === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  return { send, retry: drain, pending, failure };
}
