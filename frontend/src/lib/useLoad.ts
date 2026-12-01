import { useCallback, useEffect, useState } from "react";

import { getErrorMessage } from "../api";

export type Load<T> = { data: T } | { error: string } | null;

/**
 * Fetches data when a page opens. `state` is null while loading. `fetcher` must be stable (a
 * module-level function, or wrapped in useCallback), otherwise it would fetch on every render.
 */
export function useLoad<T>(fetcher: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<Load<T>>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetcher(controller.signal)
      .then((data) => setState({ data }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setState({ error: getErrorMessage(err) });
      });
    return () => controller.abort();
  }, [fetcher, attempt]);

  const retry = useCallback(() => {
    setState(null);
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}
