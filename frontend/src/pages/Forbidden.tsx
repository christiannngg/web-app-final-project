import { Link } from "react-router-dom";

import { useDocumentTitle } from "../lib/useDocumentTitle";

export function Forbidden() {
  useDocumentTitle("No access");
  return (
    <>
      <h1>You don't have access to this page</h1>
      <p>It's only for administrators.</p>
      <p>
        <Link to="/">Go back to the home page</Link>
      </p>
    </>
  );
}
