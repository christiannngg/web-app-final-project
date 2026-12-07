import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { sharingApi, type Notice } from "../../api";
import { useAuthStore } from "../../stores/authStore";
import { Button } from "../ui/Button";
import styles from "./Notices.module.css";

/** Messages for the signed-in person, such as "an admin unpublished your deck". */
export function Notices() {
  const userId = useAuthStore((s) => s.user?.id);
  const [notices, setNotices] = useState<Notice[]>([]);

  useEffect(() => {
    if (userId === undefined) return;
    const controller = new AbortController();
    sharingApi.notices(controller.signal).then(
      (rows) => setNotices(rows),
      () => undefined, // a banner is a bonus: the page works without it
    );
    return () => controller.abort();
  }, [userId]);

  function dismiss(id: number) {
    setNotices((all) => all.filter((n) => n.id !== id));
    void sharingApi.dismissNotice(id).catch(() => undefined);
  }

  if (notices.length === 0) return null;
  return (
    <section className={styles.notices} aria-label="Notices">
      {notices.map((n) => (
        <div key={n.id} role="status" className={styles.notice}>
          <p>
            {n.message}
            {n.deck !== null && (
              <>
                {" "}
                <Link to={`/decks/${n.deck}`}>Open the deck</Link>
              </>
            )}
          </p>
          <Button variant="secondary" onClick={() => dismiss(n.id)}>
            Dismiss
          </Button>
        </div>
      ))}
    </section>
  );
}
