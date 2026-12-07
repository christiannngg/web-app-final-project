"""Tidy up rows nobody needs any more. Safe to run as often as you like; a daily job is plenty.

    uv run python manage.py housekeeping            # what the scheduled job runs, once a day
    uv run python manage.py housekeeping --dry-run  # say what would go, delete nothing

* expired refresh tokens (and their "used" markers), which otherwise pile up with every login
* dismissed notices older than 90 days

(The rate-limit cache trims itself.)
"""

from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken

from apps.sharing.models import Notice

NOTICE_KEEP_DAYS = 90


class Command(BaseCommand):
    help = "Delete expired refresh tokens and old dismissed notices."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Count only; delete nothing.")

    def handle(self, *args, dry_run=False, **options):
        now = timezone.now()
        tokens = OutstandingToken.objects.filter(expires_at__lt=now)
        notices = Notice.objects.filter(dismissed_at__lt=now - timedelta(days=NOTICE_KEEP_DAYS))
        counts = {"expired refresh tokens": tokens.count(), "old notices": notices.count()}

        if not dry_run:
            tokens.delete()  # cascades to the blacklist rows that point at them
            notices.delete()

        verb = "Would delete" if dry_run else "Deleted"
        for what, how_many in counts.items():
            self.stdout.write(f"{verb} {how_many} {what}.")
