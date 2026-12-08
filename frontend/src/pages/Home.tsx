import { Link } from "react-router-dom";

import { ProgressGlance } from "../components/progress/ProgressGlance";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useAuthStore } from "../stores/authStore";
import styles from "./Home.module.css";

const ACTIONS = [
  {
    id: "study",
    to: "/study",
    title: "Study what's due",
    text: "Review today's cards before they slip away.",
    cta: "Start",
    icon: "M8 5v14l11-7z",
  },
  {
    id: "decks",
    to: "/decks",
    title: "Go to your decks",
    text: "Build, organise and share your flashcards.",
    cta: "Open",
    icon: "M4 8h12v12H4zM8 8V4h12v12h-4",
  },
  {
    id: "account",
    to: "/account",
    title: "View your account",
    text: "Set your daily goal, reminders and profile.",
    cta: "View",
    icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6",
  },
];

/** The three places a signed-in person usually wants next, drawn as small stacks of cards. */
function QuickActions() {
  return (
    <nav className={styles.actions} aria-label="Quick actions">
      <p className={styles.status}>You're logged in.</p>
      <ul className={styles.grid}>
        {ACTIONS.map((action) => (
          <li key={action.id} className={`${styles.stack} ${styles[action.id]}`}>
            <Link to={action.to} className={styles.card}>
              <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
                <path d={action.icon} />
              </svg>
              <span className={styles.cardTitle}>{action.title}</span>
              <span className={styles.cardText}>{action.text}</span>
              <span className={styles.cta}>{action.cta}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Home() {
  useDocumentTitle("Home");
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  return (
    <>
      <h1 className={styles.title}>
        AI flashcards that schedule <span className={styles.highlight}>themselves</span>
      </h1>
      <p>
        Build decks, review them on a spaced-repetition schedule, and generate cards from your notes.
        The core features arrive sprint by sprint.
      </p>
      {user && <ProgressGlance />}
      {user && <QuickActions />}
      {status === "anonymous" && (
        <p>
          <Link to="/register">Create an account</Link> or <Link to="/login">log in</Link>.
        </p>
      )}
    </>
  );
}
