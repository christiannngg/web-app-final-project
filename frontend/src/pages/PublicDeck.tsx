import { useCallback, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import {
  getErrorMessage,
  isApiError,
  serverMessage,
  sharingApi, type PublicDeck as PublicDeckData } from "../api";
import { ReportModal } from "../components/sharing/ReportModal";
import styles from "../components/sharing/Sharing.module.css";
import { Button } from "../components/ui/Button";
import { Skeleton } from "../components/ui/Skeleton";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";
import { previewText, useOpenGraph } from "../lib/useOpenGraph";
import { useAuthStore } from "../stores/authStore";
import { toast } from "../stores/toastStore";

/** A shared deck, for anyone with the link. No login needed to read it. */
export function PublicDeck() {
  const { slug = "" } = useParams();
  const status = useAuthStore((s) => s.status);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  useDocumentTitle("Shared deck");

  // Wait until we know who is looking, so the Clone button is right the first time.
  if (status === "loading") return <Skeleton lines={4} label="Loading the shared deck" />;
  return <Loaded key={`${slug}:${userId}`} slug={slug} />;
}

function Loaded({ slug }: { slug: string }) {
  const fetcher = useCallback(
    // A 404 is an answer, not a failure: the link doesn't work (never did, revoked, unpublished).
    (signal: AbortSignal) =>
      sharingApi.get(slug, signal).catch((error: unknown) => {
        if (isApiError(error) && error.status === 404) return "gone" as const;
        throw error;
      }),
    [slug],
  );
  const { state, retry } = useLoad(fetcher);

  if (state === null) return <Skeleton lines={5} label="Loading the shared deck" />;
  if ("error" in state) return <Problem message={state.error} gone={false} retry={retry} />;
  if (state.data === "gone") return <Problem message="" gone retry={retry} />;
  return <Deck slug={slug} deck={state.data} />;
}

function Problem({ message, gone, retry }: { message: string; gone: boolean; retry: () => void }) {
  useDocumentTitle(gone ? "Link not found" : "Shared deck");
  return (
    <div role="alert">
      <h1>{gone ? "This link doesn't work" : "We couldn't load this deck"}</h1>
      {gone ? (
        <p>
          The deck may have been unshared or removed, or the link may have been copied wrongly. Ask
          the person who sent it for a new one.
        </p>
      ) : (
        <>
          <p>{message}</p>
          <Button onClick={retry}>Try again</Button>
        </>
      )}
      <p>
        <Link to="/">Go to the home page</Link>
      </p>
    </div>
  );
}

function Deck({ slug, deck }: { slug: string; deck: PublicDeckData }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [cloning, setCloning] = useState(false);
  const [reporting, setReporting] = useState(false);
  useDocumentTitle(deck.title);
  useOpenGraph(deck.title, previewText(deck.description, deck.card_count, deck.author));
  const { signed_in: signedIn, is_owner: isOwner, clone_id: cloneId } = deck.viewer;
  const here = { from: location };

  async function clone() {
    setCloning(true);
    try {
      const { deck: copy, already_cloned } = await sharingApi.clone(slug);
      toast.success(already_cloned ? "You already had a copy." : "Copied to your decks.");
      navigate(`/decks/${copy.id}`);
    } catch (error) {
      toast.error(serverMessage(error) ?? getErrorMessage(error));
      setCloning(false);
    }
  }

  return (
    <>
      <h1>{deck.title}</h1>
      <p className={styles.by}>
        Shared by {deck.author} · {deck.card_count} {deck.card_count === 1 ? "card" : "cards"}
      </p>
      {deck.description && <p>{deck.description}</p>}
      {deck.tags.length > 0 && (
        <ul aria-label="Tags" className={styles.row} style={{ listStyle: "none", padding: 0 }}>
          {deck.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}

      <div className={styles.row} style={{ margin: "var(--space-4) 0" }}>
        {isOwner ? (
          <p className={styles.info}>This is your deck. You can manage it from your decks.</p>
        ) : signedIn ? (
          cloneId ? (
            <Link to={`/decks/${cloneId}`}>You have a copy of this deck. Open it</Link>
          ) : (
            <Button loading={cloning} onClick={() => void clone()}>
              Copy to my decks
            </Button>
          )
        ) : (
          <p>
            <Link to="/login" state={here}>
              Log in
            </Link>{" "}
            or{" "}
            <Link to="/register" state={here}>
              sign up
            </Link>{" "}
            to copy this deck and study it.
          </p>
        )}
        {signedIn && !isOwner && (
          <Button variant="secondary" onClick={() => setReporting(true)}>
            Report this deck
          </Button>
        )}
      </div>

      <h2>Cards</h2>
      <ol className={styles.cards} aria-label="Cards in this deck">
        {deck.cards.map((card, i) => (
          <li key={i} className={styles.card}>
            <p className={styles.side}>
              <span className={styles.sideLabel}>Front</span>
              {card.front}
            </p>
            <p className={styles.side}>
              <span className={styles.sideLabel}>Back</span>
              {card.back}
            </p>
            {card.hint && <p className={styles.hint}>Hint: {card.hint}</p>}
          </li>
        ))}
      </ol>

      {reporting && <ReportModal slug={slug} onClose={() => setReporting(false)} />}
    </>
  );
}
