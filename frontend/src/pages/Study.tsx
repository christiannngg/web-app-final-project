import { useCallback } from "react";
import { useParams } from "react-router-dom";

import { isApiError, studyApi } from "../api";
import { NothingDue } from "../components/study/NothingDue";
import { ReviewSession } from "../components/study/ReviewSession";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";
import { NotFound } from "./NotFound";

/** `/study` studies everything that is due; `/decks/:deckId/study` one deck. */
export function Study() {
  const { deckId } = useParams();
  if (deckId !== undefined && !/^\d{1,18}$/.test(deckId)) return <NotFound />;
  return <LoadQueue key={deckId ?? "all"} deckId={deckId === undefined ? null : Number(deckId)} />;
}

function LoadQueue({ deckId }: { deckId: number | null }) {
  useDocumentTitle("Study");
  // "Not yours or not there" is an answer to show, not an error to retry.
  const fetcher = useCallback(
    async (signal: AbortSignal) => {
      try {
        return await studyApi.due(deckId === null ? {} : { deck: deckId }, signal);
      } catch (err) {
        if (isApiError(err) && err.status === 404) return null;
        throw err;
      }
    },
    [deckId],
  );
  const { state, retry } = useLoad(fetcher);

  if (state === null) {
    return (
      <>
        <h1>Study</h1>
        <Skeleton lines={4} label="Getting your cards ready" />
      </>
    );
  }
  if ("error" in state) {
    return (
      <>
        <h1>Study</h1>
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      </>
    );
  }
  const queue = state.data;
  if (queue === null) return <NotFound />;

  const deckTitle = deckId === null ? null : (queue.cards[0]?.deck_title ?? null);
  if (queue.cards.length === 0) {
    return <NothingDue queue={queue} deckId={deckId} deckTitle={deckTitle} />;
  }
  return <ReviewSession cards={queue.cards} deckId={deckId} deckTitle={deckTitle} />;
}
