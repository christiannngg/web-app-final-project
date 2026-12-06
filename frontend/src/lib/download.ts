import { MAX_IMPORT_BYTES } from "../api/portability";

/** Hands a file to the browser's download. The link is added to the page for the click only. */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before the address stops working.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A safe, plain file name from a deck title. */
export function csvName(title?: string, date = new Date()): string {
  const slug = (title ?? "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 40);
  return `${slug || "decks"}-${date.toISOString().slice(0, 10)}.csv`;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Why a file can be turned away before it is sent, or null. The server checks all of this again. */
export function fileProblem(file: File): string | null {
  if (!/\.csv$/i.test(file.name))
    return "Choose a .csv file. Excel or Sheets can save one.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_IMPORT_BYTES) {
    return `That file is ${fileSize(file.size)}. The limit is ${fileSize(MAX_IMPORT_BYTES)}.`;
  }
  return null;
}
