import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import {
  getErrorMessage,
  isApiError,
  searchApi,
  type CardHit,
  type Deck,
  type DueStatus,
  type Page,
  type SearchFilters,
  type StudySummary,
} from "../../api";
import folderStyles from "../decks/Folders.module.css";
import { studyLine } from "../../lib/studyLine";
import { Button } from "../ui/Button";
import { LinkButton } from "../ui/LinkButton";
import { Skeleton } from "../ui/Skeleton";
import styles from "./Search.module.css";

const STATUS_LABELS: Record<DueStatus, string> = {
  due: "Due today",
  new: "New",
  later: "Studied",
};

type Result<T> = { page: number; data: Page<T> } | { page: number; error: string } | null;

/** One page of results at a time. `loading` is true from asking for a page until it arrives. */
function usePagedSearch<T>(load: (page: number, signal: AbortSignal) => Promise<Page<T>>) {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result<T>>(null);

  useEffect(() => {
    const controller = new AbortController();
    load(page, controller.signal)
      .then((data) => setResult({ page, data }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        // Results shrank while someone was on a late page (a deck was deleted, say): start over.
        if (isApiError(err) && err.status === 404 && page > 1) setPage(1);
        else setResult({ page, error: getErrorMessage(err) });
      });
    return () => controller.abort();
  }, [load, page, attempt]);

  const loading = result === null || result.page !== page;
  const retry = () => {
    setResult(null);
    setAttempt((n) => n + 1);
  };
  const data = result && "data" in result ? result.data : null;
  const error = !loading && result && "error" in result ? result.error : null;
  return { page, setPage, data, error, loading, retry };
}

interface SearchResultsProps {
  filters: SearchFilters;
  summary: StudySummary | null;
  onClear: () => void;
  onBusyChange?: (busy: boolean) => void;
}

/**
 * Decks and cards matching the search, a page of each. Give it a new `key` when the filters
 * change: that starts again from page 1.
 */
export function SearchResults({ filters, summary, onClear, onBusyChange }: SearchResultsProps) {
  const loadDecks = useCallback(
    (page: number, signal: AbortSignal) => searchApi.decks(filters, page, signal),
    [filters],
  );
  const loadCards = useCallback(
    (page: number, signal: AbortSignal) => searchApi.cards(filters, page, signal),
    [filters],
  );
  const decks = usePagedSearch<Deck>(loadDecks);
  const cards = usePagedSearch<CardHit>(loadCards);
  const busy = decks.loading || cards.loading;

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  // Going away mid-search must not leave the search box showing a spinner.
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const firstLoad = decks.data === null && cards.data === null && busy;
  if (firstLoad) {
    return <Skeleton lines={4} label="Searching" />;
  }

  const deckCount = decks.data?.count ?? 0;
  const cardCount = cards.data?.count ?? 0;
  const failed = decks.error ?? cards.error;
  const nothing = !busy && !failed && deckCount === 0 && cardCount === 0;

  return (
    <div className={styles.results} aria-busy={busy}>
      <p className={styles.summary} role="status">
        {busy
          ? "Searching…"
          : failed
            ? ""
            : nothing
              ? "No results"
              : `${plural(deckCount, "deck", "decks")} and ${plural(cardCount, "card", "cards")} found`}
      </p>

      {failed && (
        <div role="alert">
          <p>{failed}</p>
          <Button
            onClick={() => {
              if (decks.error) decks.retry();
              if (cards.error) cards.retry();
            }}
          >
            Try again
          </Button>
        </div>
      )}

      {nothing && (
        <div className={styles.empty}>
          <p>
            No decks or cards match
            {filters.q ? <> “{filters.q}”</> : " those filters"}.
          </p>
          <p>Check the spelling, try fewer words, or remove a filter.</p>
          <Button onClick={onClear}>Clear filters</Button>
        </div>
      )}

      {deckCount > 0 && decks.data && (
        <section className={styles.section} aria-labelledby="deck-results">
          <h2 id="deck-results">Decks ({deckCount})</h2>
          <ul className={`${styles.list} ${styles.deckList}`} aria-label="Matching decks">
            {decks.data.results.map((deck) => (
              <DeckHit key={deck.id} deck={deck} summary={summary} />
            ))}
          </ul>
          <Pager label="Deck results" data={decks.data} onPage={decks.setPage} busy={decks.loading} />
        </section>
      )}

      {cardCount > 0 && cards.data && (
        <section className={styles.section} aria-labelledby="card-results">
          <h2 id="card-results">Cards ({cardCount})</h2>
          <ul className={styles.list} aria-label="Matching cards">
            {cards.data.results.map((card) => (
              <li key={card.id} className={styles.hit}>
                <p className={styles.front}>{card.front}</p>
                <p className={styles.back}>{card.back}</p>
                <p className={styles.meta}>
                  <Link to={`/decks/${card.deck}`}>{card.deck_title}</Link>
                  <span
                    className={`${styles.status} ${card.status === "due" ? styles.statusDue : ""}`}
                  >
                    {STATUS_LABELS[card.status]}
                  </span>
                </p>
              </li>
            ))}
          </ul>
          <Pager label="Card results" data={cards.data} onPage={cards.setPage} busy={cards.loading} />
        </section>
      )}
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function DeckHit({ deck, summary }: { deck: Deck; summary: StudySummary | null }) {
  const line = studyLine(deck, summary);
  return (
    <li className={styles.hit}>
      <h3>
        <Link to={`/decks/${deck.id}`}>{deck.title}</Link>
      </h3>
      {deck.description && <p className={styles.description}>{deck.description}</p>}
      {deck.tags.length > 0 && (
        <ul className={folderStyles.tags} aria-label={`Tags on ${deck.title}`}>
          {deck.tags.map((tag) => (
            <li key={tag} className={folderStyles.tag}>
              {tag}
            </li>
          ))}
        </ul>
      )}
      <p className={styles.meta}>
        {deck.card_count === 1 ? "1 card" : `${deck.card_count} cards`}
        {line && <> · {line}</>}
      </p>
      {deck.card_count > 0 && (
        <div>
          <LinkButton to={`/decks/${deck.id}/study`} aria-label={`Study ${deck.title}`}>
            Study
          </LinkButton>
        </div>
      )}
    </li>
  );
}

function Pager<T>({
  label,
  data,
  onPage,
  busy,
}: {
  label: string;
  data: Page<T>;
  onPage: (page: number) => void;
  busy: boolean;
}) {
  if (data.pages <= 1) return null;
  return (
    <nav className={styles.pager} aria-label={label}>
      <Button variant="secondary" disabled={busy || data.page <= 1} onClick={() => onPage(data.page - 1)}>
        Previous
      </Button>
      <p>
        Page {data.page} of {data.pages}
      </p>
      <Button
        variant="secondary"
        disabled={busy || data.page >= data.pages}
        onClick={() => onPage(data.page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}
