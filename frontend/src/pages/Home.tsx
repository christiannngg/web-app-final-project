import { Link } from "react-router-dom";

import { useDocumentTitle } from "../lib/useDocumentTitle";

export function Home() {
  useDocumentTitle("Home");
  return (
    <>
      <h1>AI flashcards that schedule themselves</h1>
      <p>
        Build decks, review them on a spaced-repetition schedule, and generate cards from your notes.
        The core features arrive sprint by sprint — this is the deployed foundation.
      </p>
      <p>
        <Link to="/feedback-demo">Try the toast, spinner and skeleton demo</Link>
      </p>
    </>
  );
}
