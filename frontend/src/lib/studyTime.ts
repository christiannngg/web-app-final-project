/** "tomorrow at 12:00 AM" or "Wed, Dec 9 at 12:00 AM", in the given timezone. */
export function comeBackText(iso: string, timeZone: string, now: Date = new Date()): string {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return "later";
  const zone = validZone(timeZone);
  const day = (date: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const time = new Intl.DateTimeFormat(undefined, {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
  }).format(when);
  const label =
    day(when) === day(tomorrow)
      ? "tomorrow"
      : day(when) === day(now)
        ? "today"
        : new Intl.DateTimeFormat(undefined, {
            timeZone: zone,
            weekday: "short",
            month: "short",
            day: "numeric",
          }).format(when);
  return `${label} at ${time}`;
}

function validZone(name: string): string | undefined {
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: name });
    return name;
  } catch {
    return undefined; // an unknown name: fall back to this device's timezone
  }
}
