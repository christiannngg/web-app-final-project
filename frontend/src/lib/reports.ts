import type { ReportRow } from "../api";

const STATUS_TEXT = {
  open: "Open",
  dismissed: "Dismissed",
  actioned: "Deck unpublished",
} as const;

export function statusText(status: ReportRow["status"]) {
  return STATUS_TEXT[status];
}
