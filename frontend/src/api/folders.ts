import { api } from "./client";

export interface Folder {
  id: number;
  name: string;
  deck_count: number;
  /** ISO 8601, UTC */
  created_at: string;
}

export const foldersApi = {
  list: (signal?: AbortSignal) => api.get<Folder[]>("/folders/", { signal }),
  create: (name: string) => api.post<Folder>("/folders/", { name }),
  rename: (id: number, name: string) => api.patch<Folder>(`/folders/${id}/`, { name }),
  /** The folder's decks are kept; they become "Unfiled". */
  remove: (id: number) => api.delete<void>(`/folders/${id}/`),
};
