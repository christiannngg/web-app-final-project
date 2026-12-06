import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { getErrorMessage, reminderApi } from "../api";
import { Button } from "../components/ui/Button";
import { useDocumentTitle } from "../lib/useDocumentTitle";

/**
 * Where the link in a reminder email lands. It works without signing in. Nothing happens until the
 * person presses the button, so a mail scanner that opens the link cannot unsubscribe anyone.
 */
export function Unsubscribe() {
  useDocumentTitle("Unsubscribe");
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [state, setState] = useState<"ready" | "working" | "done" | { error: string }>("ready");

  if (!token) {
    return (
      <>
        <h1>Unsubscribe from reminders</h1>
        <p role="alert">
          This link is incomplete. Open the link from your reminder email again, or turn reminders
          off in your <Link to="/account">account settings</Link>.
        </p>
      </>
    );
  }

  async function unsubscribe() {
    setState("working");
    try {
      await reminderApi.unsubscribe(token);
      setState("done");
    } catch (err) {
      setState({ error: getErrorMessage(err) });
    }
  }

  if (state === "done") {
    return (
      <>
        <h1>You're unsubscribed</h1>
        <p role="status">We won't email you daily reminders any more.</p>
        <p>
          Changed your mind? You can turn them back on in your{" "}
          <Link to="/account">account settings</Link>.
        </p>
      </>
    );
  }
  return (
    <>
      <h1>Unsubscribe from reminders</h1>
      <p>Stop the daily study reminder emails? Your decks and progress aren't affected.</p>
      {typeof state === "object" && (
        <p role="alert">{state.error}</p>
      )}
      <Button onClick={unsubscribe} loading={state === "working"}>
        Unsubscribe
      </Button>
    </>
  );
}
