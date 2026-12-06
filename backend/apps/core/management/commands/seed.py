"""Creates (or refreshes) the demo account and its content: 3 decks, 40 cards, folders and tags.

    SEED_DEMO_PASSWORD='...' uv run python manage.py seed

Safe to run again: anything already there is left alone, so nothing is duplicated and the demo
user's own edits survive. `--reset` deletes the demo user's decks, folders and tags first and
rebuilds them. It only ever touches the demo account.
"""

import os

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import Profile, User, normalize_email
from apps.decks import seed_data
from apps.decks.models import Card, Deck, Folder, Tag, prune_tags

DEFAULT_EMAIL = "demo@example.com"


class Command(BaseCommand):
    help = (
        "Create the demo user with 3 decks, 40 cards, folders and tags (needs SEED_DEMO_PASSWORD)."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Delete the demo user's decks, folders and tags first, then rebuild them.",
        )
        parser.add_argument(
            "--allow-production",
            action="store_true",
            help="Run even though DJANGO_DEBUG is off (for the live demo).",
        )

    def handle(self, *args, reset=False, allow_production=False, **options):
        if not settings.DEBUG and not allow_production:
            raise CommandError(
                "Refusing to create demo data while DJANGO_DEBUG is off. "
                "Pass --allow-production if you really mean it."
            )
        email = normalize_email(os.environ.get("SEED_DEMO_EMAIL", DEFAULT_EMAIL))
        password = os.environ.get("SEED_DEMO_PASSWORD", "")
        if not password:
            raise CommandError(
                "Set SEED_DEMO_PASSWORD (the demo account's password) and run again."
            )

        user = User.objects.filter(email=email).first()
        if user is None:
            try:
                validate_password(password, User(email=email))
            except ValidationError as exc:
                raise CommandError(
                    "SEED_DEMO_PASSWORD is too weak: " + " ".join(exc.messages)
                ) from exc
        elif user.is_staff or user.is_superuser:
            raise CommandError(f"{email} is an admin account; the seed only works on a demo user.")

        with transaction.atomic():
            created_user = user is None
            if created_user:
                user = User.objects.create_user(email, password)
            Profile.objects.get_or_create(user=user, defaults={"display_name": "Demo learner"})
            if reset:
                user.decks.all().delete()
                user.folders.all().delete()
                prune_tags(user)
            made = self._fill(user)

        self.stdout.write(
            self.style.SUCCESS(
                f"{email}: {'created' if created_user else 'already existed'}; "
                f"{made['decks']} decks, {made['cards']} cards, {made['folders']} folders added "
                f"({user.decks.count()} decks, {Card.objects.filter(deck__owner=user).count()} "
                f"cards in total)."
            )
        )

    def _fill(self, user) -> dict[str, int]:
        made = {"decks": 0, "cards": 0, "folders": 0}
        folders = {}
        for name in seed_data.FOLDERS:
            folders[name], new = Folder.objects.get_or_create(
                owner=user, name__iexact=name, defaults={"name": name}
            )
            made["folders"] += new
        for spec in seed_data.DECKS:
            if Deck.objects.filter(owner=user, title__iexact=spec["title"]).exists():
                continue  # already there (maybe edited): leave it alone
            deck = Deck.objects.create(
                owner=user,
                title=spec["title"],
                description=spec["description"],
                folder=folders.get(spec["folder"]),
            )
            Card.objects.bulk_create(
                Card(deck=deck, front=front, back=back, hint=hint, position=i)
                for i, (front, back, hint) in enumerate(spec["cards"], start=1)
            )
            deck.tags.set(
                Tag.objects.get_or_create(owner=user, name__iexact=n, defaults={"name": n})[0]
                for n in spec["tags"]
            )
            made["decks"] += 1
            made["cards"] += len(spec["cards"])
        return made
