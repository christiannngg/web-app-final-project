import { useState } from "react";

import { getErrorMessage, portabilityApi } from "../../api";
import { csvName, saveBlob } from "../../lib/download";
import { useToastStore } from "../../stores/toastStore";
import { Button } from "../ui/Button";

/** Downloads one deck, or all of them, as a CSV file. */
export function ExportButton({
  deck,
  children,
}: {
  deck?: { id: number; title: string };
  children: string;
}) {
  const [busy, setBusy] = useState(false);
  const show = useToastStore((s) => s.show);

  async function download() {
    setBusy(true);
    try {
      const file = await portabilityApi.exportCsv(deck?.id);
      saveBlob(file, csvName(deck?.title));
      show(
        "success",
        deck ? `Exported “${deck.title}”.` : "Exported all your decks.",
      );
    } catch (error) {
      show("error", getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="secondary" loading={busy} onClick={download}>
      {children}
    </Button>
  );
}
