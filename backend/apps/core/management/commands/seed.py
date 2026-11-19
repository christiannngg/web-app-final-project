from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Create demo data (demo user, decks, cards). Stub in Sprint 0; filled in from Sprint 2."

    def handle(self, *args, **options):
        # TODO(S2-4): demo user, 3 decks, 40 cards, tags and folders. Must be idempotent.
        self.stdout.write(self.style.WARNING("seed: nothing to seed yet (stub)."))
