import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  MAX_IMPORT_BYTES,
  getErrorMessage,
  portabilityApi,
  type ImportReport,
} from "../api";
import { ExportButton } from "../components/portability/ExportButton";
import styles from "../components/portability/Portability.module.css";
import { Button } from "../components/ui/Button";
import { LinkButton } from "../components/ui/LinkButton";
import { fileProblem, fileSize } from "../lib/download";
import { plural } from "../lib/progress";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useToastStore } from "../stores/toastStore";

type Step =
  | { name: "choose" }
  | { name: "checking"; file: File }
  | { name: "preview"; file: File; report: ImportReport }
  | { name: "importing"; file: File; report: ImportReport }
  | { name: "done"; report: ImportReport };

export function Import() {
  useDocumentTitle("Import and export");
  const [step, setStep] = useState<Step>({ name: "choose" });
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const show = useToastStore((s) => s.show);

  const reset = () => {
    setStep({ name: "choose" });
    setProblem(null);
    if (input.current) input.current.value = "";
  };

  async function choose(file: File | undefined) {
    if (!file) return;
    const early = fileProblem(file);
    if (early) {
      setProblem(early);
      return;
    }
    setProblem(null);
    setStep({ name: "checking", file });
    try {
      const report = await portabilityApi.preview(file);
      setStep({ name: "preview", file, report });
    } catch (error) {
      setProblem(getErrorMessage(error));
      setStep({ name: "choose" });
    }
  }

  async function confirm(file: File, report: ImportReport) {
    setStep({ name: "importing", file, report });
    try {
      const done = await portabilityApi.commit(file);
      if (done.committed) {
        show("success", `Imported ${plural(done.totals.cards, "card")}.`);
        setStep({ name: "done", report: done });
      } else {
        // The file was fine a moment ago but not any more (for example a limit was reached).
        setStep({ name: "preview", file, report: done });
      }
    } catch (error) {
      setProblem(getErrorMessage(error));
      setStep({ name: "preview", file, report });
    }
  }

  const working = step.name === "checking" || step.name === "importing";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-5)",
      }}
    >
      <h1>Import and export</h1>

      <section className={styles.panel} aria-labelledby="export-heading">
        <h2 id="export-heading">Export</h2>
        <p>
          Download your decks as a CSV file you can open in Excel or Sheets,
          back up, or import again. Study history is not included.
        </p>
        <div className={styles.row}>
          <ExportButton>Export all decks</ExportButton>
          <span>To export one deck, use the button on its page.</span>
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="import-heading">
        <h2 id="import-heading">Import</h2>

        {step.name === "done" ? (
          <>
            <p role="status">
              Imported {plural(step.report.totals.decks, "deck")} with{" "}
              {plural(step.report.totals.cards, "card")}. They start as new
              cards.
            </p>
            <div className={styles.row}>
              <LinkButton to="/decks">Go to your decks</LinkButton>
              <Button variant="secondary" onClick={reset}>
                Import another file
              </Button>
            </div>
          </>
        ) : (
          <>
            <p>
              The file needs a header row with the columns <code>deck</code>,{" "}
              <code>front</code> and <code>back</code>. <code>description</code>
              , <code>folder</code>, <code>tags</code> (separated by ;) and{" "}
              <code>hint</code> are optional. Up to {fileSize(MAX_IMPORT_BYTES)}
              . You'll see a preview before anything is saved.
            </p>
            {(step.name === "choose" || step.name === "preview") && (
              <div className={styles.row}>
                <label htmlFor="csv-file">CSV file</label>
                <input
                  id="csv-file"
                  ref={input}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => void choose(e.target.files?.[0])}
                />
              </div>
            )}
            {problem && <p role="alert">{problem}</p>}

            {working && (
              <div>
                <p role="status">
                  {step.name === "checking" ? "Checking" : "Importing"}{" "}
                  {step.file.name} ({fileSize(step.file.size)}). Large files can
                  take a moment.
                </p>
                <div
                  className={styles.bar}
                  role="progressbar"
                  aria-label={
                    step.name === "checking" ? "Checking the file" : "Importing"
                  }
                />
              </div>
            )}

            {(step.name === "preview" || step.name === "importing") && (
              <Preview
                report={step.report}
                busy={step.name === "importing"}
                onConfirm={() => confirm(step.file, step.report)}
                onCancel={reset}
              />
            )}
          </>
        )}
      </section>
      <p>
        <Link to="/decks">Back to your decks</Link>
      </p>
    </div>
  );
}

function Preview({
  report,
  busy,
  onConfirm,
  onCancel,
}: {
  report: ImportReport;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { totals } = report;
  const hidden = report.error_count - report.errors.length;

  return (
    <div>
      <h3>Preview</h3>
      {report.ok ? (
        <p role="status" className={styles.where}>
          This will add {plural(totals.decks, "deck")} with{" "}
          {plural(totals.cards, "card")}
          {totals.new_folders.length > 0 &&
            ` and ${plural(totals.new_folders.length, "new folder")} (${totals.new_folders.join(", ")})`}
          . Nothing is saved yet.
        </p>
      ) : (
        <p role="alert" className={styles.where}>
          {plural(report.error_count, "problem")} found. Nothing was imported.
          Fix the file and choose it again.
        </p>
      )}

      {report.errors.length > 0 && (
        <ul className={styles.problems} aria-label="Problems">
          {report.errors.map((e, i) => (
            <li key={i}>
              {e.row !== null ? `Row ${e.row}` : "File"}
              {e.column ? `, ${e.column}` : ""}: {e.message}
            </li>
          ))}
          {hidden > 0 && <li>…and {plural(hidden, "more problem")}.</li>}
        </ul>
      )}

      {report.warnings.length > 0 && (
        <ul className={styles.list} aria-label="Notes">
          {report.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      {report.ok && (
        <ul className={styles.list} aria-label="Decks in this file">
          {report.decks.map((d) => (
            <li key={d.final_title}>
              <strong>{d.final_title}</strong>
              {d.renamed && ` (you already have “${d.title}”)`} —{" "}
              {plural(d.card_count, "card")}
              {d.folder && `, in ${d.folder}`}
              {d.sample.length > 0 && (
                <span className={styles.sample}>
                  {" "}
                  — e.g. {d.sample[0].front} → {d.sample[0].back}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className={styles.row}>
        {report.ok && (
          <Button loading={busy} onClick={onConfirm}>
            Import {plural(totals.cards, "card")}
          </Button>
        )}
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          Choose another file
        </Button>
      </div>
    </div>
  );
}
