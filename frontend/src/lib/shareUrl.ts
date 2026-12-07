/** The address people open to see a shared deck. */
export function shareUrl(slug: string): string {
  return `${window.location.origin}/s/${slug}`;
}
