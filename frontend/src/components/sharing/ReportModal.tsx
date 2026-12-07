import { useState, type FormEvent } from "react";

import {
  REPORT_REASONS,
  getErrorMessage,
  serverMessage,
  sharingApi,
  type ReportReason,
} from "../../api";
import { toast } from "../../stores/toastStore";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { SelectField } from "../ui/SelectField";
import { TextAreaField } from "../ui/TextAreaField";

const NONE = "Choose a reason…";
const labels = REPORT_REASONS.map((r) => r.label);

export function ReportModal({ slug, onClose }: { slug: string; onClose: () => void }) {
  const [reason, setReason] = useState<string>(NONE);
  const [details, setDetails] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const chosen = REPORT_REASONS.find((r) => r.label === reason);
    if (!chosen) {
      setReasonError(["Choose a reason."]);
      return;
    }
    setReasonError([]);
    setProblem(null);
    setSending(true);
    try {
      await sharingApi.report(slug, { reason: chosen.value as ReportReason, details: details.trim() });
      toast.success("Thanks. An admin will take a look.");
      onClose();
    } catch (error) {
      setProblem(serverMessage(error) ?? getErrorMessage(error));
      setSending(false);
    }
  }

  return (
    <Modal title="Report this deck" onClose={onClose} busy={sending}>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <SelectField
          label="Reason"
          options={[NONE, ...labels]}
          value={reason}
          errors={reasonError}
          onChange={(e) => setReason(e.target.value)}
          data-autofocus
        />
        <TextAreaField
          label="Details (optional)"
          hint="Anything that helps an admin, up to 500 characters."
          value={details}
          maxLength={500}
          onChange={(e) => setDetails(e.target.value)}
        />
        {problem && <p role="alert">{problem}</p>}
        <p>
          <Button type="submit" loading={sending}>
            Send report
          </Button>{" "}
          <Button variant="secondary" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
        </p>
      </form>
    </Modal>
  );
}
