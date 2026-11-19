import { Link } from "react-router-dom";

import { useDocumentTitle } from "../lib/useDocumentTitle";

export function NotFound() {
  useDocumentTitle("Page not found");
  return (
    <>
      <h1>Page not found</h1>
      <p>Sorry, we couldn't find that page. It may have moved, or the link may be wrong.</p>
      <p>
        <Link to="/">Go back to the home page</Link>
      </p>
    </>
  );
}
