import { useEffect } from "react";

/**
 * Sets the Open Graph title and description (what a link preview shows) while a page is open.
 * Crawlers don't run scripts, so the Vercel middleware writes the same tags into the HTML for
 * /s/ links; this keeps the page right for people who arrive by navigating inside the app.
 */
export function useOpenGraph(title: string, description: string) {
  useEffect(() => {
    const made: HTMLMetaElement[] = [];
    const set = (property: string, content: string) => {
      let tag = document.head.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
      if (!tag) {
        tag = document.createElement("meta");
        tag.setAttribute("property", property);
        document.head.append(tag);
        made.push(tag);
      }
      tag.setAttribute("content", content);
    };
    set("og:title", title);
    set("og:description", description);
    set("og:type", "website");
    return () => made.forEach((tag) => tag.remove());
  }, [title, description]);
}

/** One line for a preview: the description, or how many cards there are. */
export function previewText(description: string, cards: number, author: string): string {
  if (description) return description.length > 160 ? `${description.slice(0, 157)}…` : description;
  return `${cards} ${cards === 1 ? "card" : "cards"} shared by ${author}`;
}
