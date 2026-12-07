import { useRef, useState } from "react";

import { decksApi, type Deck } from "../../api";
import { shareUrl } from "../../lib/shareUrl";
import { toast } from "../../stores/toastStore";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import styles from "./Sharing.module.css";

/** On a deck's page: turn the public link on or off, and copy it. */
export function ShareControls({ deck, onChange }: { deck: Deck; onChange: (deck: Deck) => void }) {
  const [dialog, setDialog] = useState<"share" | "stop" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = () => setDialog(null);

  async function share() {
    onChange(await decksApi.share(deck.id));
    toast.success("Your deck is public. Anyone with the link can view it.");
    close();
  }

  async function stop() {
    onChange(await decksApi.unshare(deck.id));
    toast.success("Sharing is off. The old link no longer works.");
    close();
  }

  async function copy() {
    const link = shareUrl(deck.share_slug!);
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copied.");
    } catch {
      // No clipboard permission: select the text so Ctrl+C works.
      input.current?.select();
      toast.info("Press Ctrl+C (or ⌘C) to copy the link.");
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="share-heading">
      <h2 id="share-heading">Sharing</h2>

      {deck.sharing_locked && (
        <p role="alert" className={styles.notice}>
          An admin unpublished this deck, so it can't be shared for now.
          {deck.sharing_note && ` Reason: ${deck.sharing_note}`}
        </p>
      )}

      {deck.is_public && deck.share_slug ? (
        <>
          <p>Anyone with this link can view the deck. They can't edit it.</p>
          <div className={styles.row}>
            <input
              ref={input}
              className={styles.link}
              readOnly
              aria-label="Public link"
              value={shareUrl(deck.share_slug)}
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button variant="secondary" onClick={() => void copy()}>
              Copy link
            </Button>
            <Button variant="secondary" onClick={() => setDialog("stop")}>
              Stop sharing
            </Button>
          </div>
        </>
      ) : (
        !deck.sharing_locked && (
          <>
            <p>This deck is private. Make it public to get a link you can send to classmates.</p>
            <div className={styles.row}>
              <Button
                variant="secondary"
                onClick={() => setDialog("share")}
                disabled={deck.card_count === 0}
              >
                Share deck…
              </Button>
              {deck.card_count === 0 && <span>Add a card first.</span>}
            </div>
          </>
        )
      )}

      {dialog === "share" && (
        <ConfirmDialog
          title="Make this deck public?"
          confirmLabel="Make public"
          variant="primary"
          onConfirm={share}
          onClose={close}
        >
          <p>
            Anyone with the link can see <strong>{deck.title}</strong>: its cards, tags and
            description, and your display name (or "A learner" if you haven't set one). Your email
            is never shown. You can stop sharing at any time.
          </p>
        </ConfirmDialog>
      )}
      {dialog === "stop" && (
        <ConfirmDialog
          title="Stop sharing this deck?"
          confirmLabel="Stop sharing"
          onConfirm={stop}
          onClose={close}
        >
          <p>
            The current link will stop working for good. If you share the deck again, it gets a new
            link. People who already copied the deck keep their copies.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
