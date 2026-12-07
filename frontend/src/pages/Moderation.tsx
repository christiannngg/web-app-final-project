import { useCallback, useState } from "react";

import { moderationApi, type ReportRow } from "../api";
import { ReportPanel } from "../components/moderation/ReportPanel";
import styles from "../components/moderation/Moderation.module.css";
import { Button } from "../components/ui/Button";
import { SelectField } from "../components/ui/SelectField";
import { Skeleton } from "../components/ui/Skeleton";
import { plural } from "../lib/progress";
import { statusText } from "../lib/reports";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useLoad } from "../lib/useLoad";
import account from "./Account.module.css";

const FILTERS = { "Open reports": "open", Resolved: "resolved", All: "all" } as const;
type Filter = (typeof FILTERS)[keyof typeof FILTERS];
const LABELS = Object.keys(FILTERS);

export function Moderation() {
  useDocumentTitle("Moderation");
  const [filter, setFilter] = useState<Filter>("open");
  const [selected, setSelected] = useState<number | null>(null);
  const fetcher = useCallback(
    (signal: AbortSignal) => moderationApi.reports(filter, signal),
    [filter],
  );
  const { state, retry } = useLoad(fetcher);
  const totals = useLoad(moderationApi.summary);

  return (
    <>
      <h1>Moderation</h1>

      <SelectField
        label="Show"
        options={LABELS}
        value={LABELS.find((l) => FILTERS[l as keyof typeof FILTERS] === filter)}
        onChange={(e) => {
          setSelected(null);
          setFilter(FILTERS[e.target.value as keyof typeof FILTERS]);
        }}
      />

      {state === null && <Skeleton lines={4} label="Loading reports" />}
      {state && "error" in state && (
        <div role="alert">
          <p>{state.error}</p>
          <Button onClick={retry}>Try again</Button>
        </div>
      )}
      {state && "data" in state && (
        <Queue
          rows={state.data.reports}
          total={state.data.total}
          filter={filter}
          selected={selected}
          onSelect={setSelected}
          onChanged={() => {
            setSelected(null);
            retry();
          }}
        />
      )}

      <h2>Accounts</h2>
      {totals.state === null && <Skeleton lines={2} label="Loading account totals" />}
      {totals.state && "error" in totals.state && (
        <div role="alert">
          <p>{totals.state.error}</p>
          <Button onClick={totals.retry}>Try again</Button>
        </div>
      )}
      {totals.state && "data" in totals.state && (
        <dl className={account.details}>
          <dt>Active accounts</dt>
          <dd>{totals.state.data.users}</dd>
          <dt>Administrators</dt>
          <dd>{totals.state.data.admins}</dd>
        </dl>
      )}
    </>
  );
}

function Queue({
  rows,
  total,
  filter,
  selected,
  onSelect,
  onChanged,
}: {
  rows: ReportRow[];
  total: number;
  filter: Filter;
  selected: number | null;
  onSelect: (id: number | null) => void;
  onChanged: () => void;
}) {
  if (rows.length === 0) {
    return (
      <p>
        {filter === "open"
          ? "No open reports. Nothing to review right now."
          : "No reports to show."}
      </p>
    );
  }
  return (
    <>
      {/* On a phone the table scrolls inside its own box, so the page never scrolls sideways. */}
      <div className={styles.tableWrap} role="region" aria-label="Reports table" tabIndex={0}>
        <table className={styles.table}>
          <caption>
            {plural(total, "report")}
            {total > rows.length ? `, showing the first ${rows.length}` : ""}
          </caption>
          <thead>
            <tr>
              <th scope="col">Deck</th>
              <th scope="col">Reason</th>
              <th scope="col">Reported</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row">{r.deck.title}</th>
                <td>{r.reason_label}</td>
                <td>{new Date(r.created_at).toLocaleDateString()}</td>
                <td>{statusText(r.status)}</td>
                <td>
                  <Button
                    variant="secondary"
                    aria-label={`Review report on ${r.deck.title}`}
                    onClick={() => onSelect(r.id)}
                  >
                    Review
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected !== null && (
        <ReportPanel
          key={selected}
          id={selected}
          onClose={() => onSelect(null)}
          onResolved={onChanged}
        />
      )}
    </>
  );
}
