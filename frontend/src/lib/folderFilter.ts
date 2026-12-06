/** Which decks the list shows: all of them, the unfiled ones, or those in one folder. */
export type Filter = "all" | "none" | number;

export const folderPath = (filter: Filter) =>
  filter === "all" ? "/decks" : `/decks?folder=${filter}`;
