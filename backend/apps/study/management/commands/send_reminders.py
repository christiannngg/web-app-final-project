"""Email the daily study reminder to everyone who opted in and is due one.

    uv run python manage.py send_reminders            # what the scheduled job runs, every hour
    uv run python manage.py send_reminders --dry-run  # say who would get one, send nothing
    uv run python manage.py send_reminders --now 2026-12-07T18:30:00Z   # pretend it is then

Each person has their own reminder hour in their own timezone, so running this hourly reaches
everyone at the right time. Running it more often, or twice, never sends anyone a second email in
a day. In development the emails are printed to the console.
"""

from datetime import datetime
from datetime import timezone as dt_timezone

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.study.reminders import send_reminders

UTC = dt_timezone.utc  # noqa: UP017 (the project supports Python 3.10)


class Command(BaseCommand):
    help = "Send the daily study reminder emails that are due now."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Send nothing; just count.")
        parser.add_argument(
            "--now",
            help="Pretend this is the time (ISO 8601, e.g. 2026-12-07T18:30:00Z). For testing.",
        )

    def handle(self, *args, dry_run=False, now=None, **options):
        if now:
            try:
                when = datetime.fromisoformat(now.replace("Z", "+00:00"))
            except ValueError as exc:
                raise CommandError(f"Could not read --now {now!r} as a date and time.") from exc
            if when.tzinfo is None:
                when = when.replace(tzinfo=UTC)
        else:
            when = timezone.now()

        outcome = send_reminders(when, dry_run=dry_run)
        if dry_run:
            self.stdout.write(
                f"Dry run: {outcome.dry_run_would_send} would be sent, {outcome.skipped} skipped."
            )
        else:
            self.stdout.write(
                self.style.SUCCESS(
                    f"Reminders: {outcome.sent} sent, {outcome.skipped} skipped, "
                    f"{outcome.failed} failed."
                )
            )
        if outcome.failed:
            raise CommandError(f"{outcome.failed} reminder(s) could not be sent.")
