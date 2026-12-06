import { api, request } from "./client";

export interface ImportIssue {
  /** Row number as a spreadsheet shows it (the header is row 1); null for a problem with the file. */
  row: number | null;
  column: string | null;
  message: string;
}

export interface ImportDeck {
  title: string;
  final_title: string;
  renamed: boolean;
  description: string;
  folder: string | null;
  tags: string[];
  card_count: number;
  sample: { front: string; back: string; hint: string }[];
}

/** What the server found in the file. The same shape comes back for a preview and an import. */
export interface ImportReport {
  ok: boolean;
  committed: boolean;
  rows: number;
  totals: { decks: number; cards: number; new_folders: string[] };
  decks: ImportDeck[];
  errors: ImportIssue[];
  error_count: number;
  warnings: string[];
}

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

function form(file: File) {
  const body = new FormData();
  body.append("file", file);
  return body;
}

export const portabilityApi = {
  /** Reads the file and says what an import would do. Saves nothing. */
  preview: (file: File, signal?: AbortSignal) =>
    api.post<ImportReport>("/import/decks/preview/", form(file), { signal }),
  /** Reads the file again and saves it all, or nothing. */
  commit: (file: File, signal?: AbortSignal) =>
    api.post<ImportReport>("/import/decks/", form(file), { signal }),
  /** One deck, or every deck when no id is given. */
  exportCsv: (deckId?: number, signal?: AbortSignal) =>
    request<Blob>(
      `/export/decks/${deckId === undefined ? "" : `?deck=${deckId}`}`,
      {
        responseType: "blob",
        signal,
      },
    ),
};
