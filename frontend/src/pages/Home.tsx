import { Link } from "react-router-dom";

import { ProgressGlance } from "../components/progress/ProgressGlance";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useAuthStore } from "../stores/authStore";

export function Home() {
  useDocumentTitle("Home");
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  return (
    <>
      <h1>AI flashcards that schedule themselves</h1>
      <p>
        Build decks, review them on a spaced-repetition schedule, and generate cards from your notes.
        The core features arrive sprint by sprint.
      </p>
      {user && <ProgressGlance />}
      {user && (
        <p>
          You're logged in. <Link to="/study">Study what's due</Link>,{" "}
          <Link to="/decks">go to your decks</Link> or <Link to="/account">view your account</Link>.
        </p>
      )}
      {status === "anonymous" && (
        <p>
          <Link to="/register">Create an account</Link> or <Link to="/login">log in</Link>.
        </p>
      )}
      <p>
        <Link to="/feedback-demo">Try the toast, spinner and skeleton demo</Link>
      </p>
    </>
  );
}
