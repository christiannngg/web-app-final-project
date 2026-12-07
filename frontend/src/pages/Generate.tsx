import { useCallback, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import {
  aiApi,
  cardsApi,
  decksApi,
  getErrorMessage,
  isApiError,
  type AiStatus,
  type Deck,
} from "../api";
import styles from "../components/generate/Generate.module.css";
import { Button } from "../components/ui/Button";
import { SelectField } from "../components/ui/SelectField";
import { Skeleton } from "../components/ui/Skeleton";
import { TextAreaField } from "../components/ui/TextAreaField";
import { TextField } from "../components/ui/TextField";
import { plural } from "../lib/progress";
import {
  acceptedCards,
  suggestionProblems,
  tally,
  toSuggestions,
  type Decision,
  type Suggestion,
} from "../lib/suggestions";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";
import { toast } from "../stores/toastStore";

const NEW_DECK = "A new deck…";

async function loadSetup(signal: AbortSignal) {
  const [status, decks] = await Promise.all([aiApi.status(signal), decksApi.list(signal)]);
  return { status, decks };
}

export function Generate() {
  useDocumentTitle("Generate cards");
  const { state, retry } = useLoad(loadSetup);

  return (
    <>
      <h1>Generate cards from notes</h1>
      {state === null && <Skeleton lines={4} label="Loading" />}
      {state && "error" in state && (
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
      {state && "data" in state && (
        <Workspace initialStatus={state.data.status} decks={state.data.decks} />
      )}
    </>
  );
}

type Phase = "input" | "working" | "review";

function Workspace({ initialStatus, decks }: { initialStatus: AiStatus; decks: Deck[] }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const requested = decks.find((d) => String(d.id) === params.get("deck"));

  const [status, setStatus] = useState(initialStatus);
  const [phase, setPhase] = useState<Phase>("input");
  const [notes, setNotes] = useState("");
  const [count, setCount] = useState("10");
  const [target, setTarget] = useState(requested?.title ?? NEW_DECK);
  const [newTitle, setNewTitle] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const controller = useRef<AbortController | null>(null);
  // If the deck was made but the cards didn't save, a retry reuses it instead of making another.
  const [madeDeck, setMadeDeck] = useState<Deck | null>(null);

  const length = notes.trim().length;
  const tooLong = length > status.max_input_chars;
  const tooShort = length < status.min_input_chars;
  const counts = Array.from({ length: status.max_cards / 5 }, (_, i) => String((i + 1) * 5));

  const generate = useCallback(async () => {
    if (tooLong || tooShort) return;
    setProblem(null);
    setPhase("working");
    const ctl = new AbortController();
    controller.current = ctl;
    try {
      const result = await aiApi.generate(notes, Number(count), ctl.signal);
      setItems(toSuggestions(result.cards));
      setStatus((s) => ({ ...s, remaining_today: result.remaining_today }));
      setShowErrors(false);
      setSaveProblem(null);
      setPhase("review");
    } catch (error) {
      if (ctl.signal.aborted) {
        setProblem("Cancelled. Your notes are still here.");
      } else {
        setProblem(getErrorMessage(error));
        // The quota may have changed (for example it ran out), so show the real number.
        aiApi.status().then(setStatus, () => undefined);
      }
      setPhase("input");
    } finally {
      controller.current = null;
    }
  }, [notes, count, tooLong, tooShort]);

  const update = (id: number, change: Partial<Suggestion>) =>
    setItems((all) => all.map((s) => (s.id === id ? { ...s, ...change } : s)));
  const decide = (id: number, decision: Decision) => update(id, { decision });

  const t = tally(items);
  const accepted = items.filter((s) => s.decision === "accepted");
  const invalid = accepted.some((s) => Object.keys(suggestionProblems(s)).length > 0);

  async function save() {
    setShowErrors(true);
    if (invalid || accepted.length === 0) return;
    const existing = decks.find((d) => d.title === target);
    if (!existing && !newTitle.trim() && !madeDeck) {
      setSaveProblem("Give the new deck a title.");
      return;
    }
    setSaving(true);
    setSaveProblem(null);
    try {
      let deck = existing ?? madeDeck;
      if (!deck) {
        deck = await decksApi.create({
          title: newTitle.trim(),
          description: "",
          folder: null,
          tags: [],
        });
        setMadeDeck(deck);
      }
      await cardsApi.createMany(deck.id, acceptedCards(items));
      toast.success(`Added ${plural(accepted.length, "card")} to “${deck.title}”.`);
      navigate(`/decks/${deck.id}`);
    } catch (error) {
      setSaveProblem(
        isApiError(error) && error.status === 400
          ? getErrorMessage(error)
          : `Nothing was saved. ${getErrorMessage(error)}`,
      );
      setSaving(false);
    }
  }

  if (!status.available) {
    return (
      <div role="alert">
        <p>
          Card suggestions aren't set up on this server yet. You can still{" "}
          <Link to="/decks">add cards by hand</Link> or paste question and answer pairs with Bulk
          add on a deck's page.
        </p>
      </div>
    );
  }

  if (phase === "working") {
    return (
      <div className={styles.form}>
        <p role="status">Reading your notes and writing cards. This can take up to half a minute.</p>
        <div className={styles.bar} role="progressbar" aria-label="Generating cards" />
        <Skeleton lines={5} label="Waiting for suggestions" />
        <p>
          <Button variant="secondary" onClick={() => controller.current?.abort()}>
            Cancel
          </Button>
        </p>
      </div>
    );
  }

  if (phase === "review") {
    return (
      <>
        <p>
          Check each suggestion. Edit the text if you like, then accept or reject it. Only accepted
          cards are saved.
        </p>
        <p>
          <Button
            variant="secondary"
            onClick={() => setItems((all) => all.map((s) => ({ ...s, decision: "accepted" })))}
          >
            Accept all
          </Button>{" "}
          <Button variant="secondary" onClick={() => setPhase("input")} disabled={saving}>
            Back to my notes
          </Button>
        </p>
        <ol className={styles.suggestions} aria-label="Suggested cards">
          {items.map((s, index) => {
            const problems = showErrors && s.decision === "accepted" ? suggestionProblems(s) : {};
            return (
              <li
                key={s.id}
                className={`${styles.suggestion} ${
                  s.decision === "accepted" ? styles.accepted : s.decision === "rejected" ? styles.rejected : ""
                }`}
              >
                <div className={styles.suggestionHeader}>
                  <strong>Suggestion {index + 1}</strong>
                  <span className={styles.state}>
                    {s.decision === "accepted" ? "✓ Accepted" : s.decision === "rejected" ? "✗ Rejected" : "Not decided"}
                  </span>
                  <span>
                    <Button
                      variant="secondary"
                      aria-pressed={s.decision === "accepted"}
                      aria-label={`Accept suggestion ${index + 1}`}
                      onClick={() => decide(s.id, "accepted")}
                    >
                      Accept
                    </Button>{" "}
                    <Button
                      variant="secondary"
                      aria-pressed={s.decision === "rejected"}
                      aria-label={`Reject suggestion ${index + 1}`}
                      onClick={() => decide(s.id, "rejected")}
                    >
                      Reject
                    </Button>
                  </span>
                </div>
                <TextAreaField
                  label={`Front ${index + 1}`}
                  value={s.front}
                  rows={2}
                  errors={problems.front ? [problems.front] : undefined}
                  onChange={(e) => update(s.id, { front: e.target.value })}
                />
                <TextAreaField
                  label={`Back ${index + 1}`}
                  value={s.back}
                  rows={2}
                  errors={problems.back ? [problems.back] : undefined}
                  onChange={(e) => update(s.id, { back: e.target.value })}
                />
                <TextField
                  label={`Hint ${index + 1} (optional)`}
                  value={s.hint}
                  errors={problems.hint ? [problems.hint] : undefined}
                  onChange={(e) => update(s.id, { hint: e.target.value })}
                />
              </li>
            );
          })}
        </ol>

        <div className={styles.form}>
          <SelectField
            label="Save accepted cards to"
            options={[...decks.map((d) => d.title), NEW_DECK]}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
          {target === NEW_DECK && !madeDeck && (
            <TextField
              label="New deck title"
              value={newTitle}
              maxLength={100}
              onChange={(e) => setNewTitle(e.target.value)}
            />
          )}
        </div>
        <div className={styles.summary}>
          <p role="status" style={{ margin: 0 }}>
            {t.accepted} accepted, {t.rejected} rejected, {t.pending} not decided
          </p>
          <Button loading={saving} disabled={t.accepted === 0} onClick={() => void save()}>
            {t.accepted === 0 ? "Save accepted cards" : `Save ${plural(t.accepted, "card")}`}
          </Button>
        </div>
        {saveProblem && <p role="alert">{saveProblem}</p>}
        {showErrors && invalid && (
          <p role="alert">Fix the problems marked above, or reject those cards.</p>
        )}
      </>
    );
  }

  const noQuota = status.remaining_today <= 0;
  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void generate();
      }}
    >
      <p>
        Paste your notes and get suggested cards. You review every card before anything is saved.
        The AI only sees what you paste here.
      </p>
      <TextAreaField
        label="Your notes"
        rows={10}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        hint={`At least ${status.min_input_chars} and at most ${status.max_input_chars.toLocaleString("en-US")} characters.`}
        errors={tooLong ? [`Your notes are ${length.toLocaleString("en-US")} characters. Paste a section at a time.`] : undefined}
      />
      <p className={`${styles.counter} ${tooLong ? styles.over : ""}`} aria-live="polite">
        {length.toLocaleString("en-US")} / {status.max_input_chars.toLocaleString("en-US")} characters
      </p>
      <SelectField
        label="How many cards"
        hint="The AI may make fewer if your notes hold fewer facts."
        options={counts}
        value={count}
        onChange={(e) => setCount(e.target.value)}
      />
      <p className={styles.counter}>
        {noQuota
          ? `You've used all ${status.daily_quota} generations for today. They reset tomorrow.`
          : `${status.remaining_today} of ${status.daily_quota} generations left today.`}
      </p>
      {problem && <p role="alert">{problem}</p>}
      <p>
        <Button type="submit" disabled={tooLong || tooShort || noQuota}>
          Generate cards
        </Button>
      </p>
      <p>
        Prefer to type? <Link to="/decks">Add cards by hand</Link> or use Bulk add on a deck.
      </p>
    </form>
  );
}
