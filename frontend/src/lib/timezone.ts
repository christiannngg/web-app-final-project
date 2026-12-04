/** The timezone this browser is set to, or undefined if it won't say. */
export function deviceTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** Every IANA timezone the browser knows, plus UTC and the given ones (a saved or device value). */
export function timezoneOptions(...extra: (string | undefined)[]): string[] {
  let known: string[] = [];
  try {
    known = Intl.supportedValuesOf("timeZone");
  } catch {
    // Older browsers: the extras below are all we can offer.
  }
  return [...new Set(["UTC", ...known, ...extra.filter((z): z is string => Boolean(z))])].sort();
}
