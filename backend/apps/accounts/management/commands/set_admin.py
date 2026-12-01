from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import User, normalize_email


class Command(BaseCommand):
    help = "Give an existing account the admin role, or take it away with --remove."

    def add_arguments(self, parser):
        parser.add_argument("email")
        parser.add_argument("--remove", action="store_true", help="Make the account a learner.")

    def handle(self, *args, email, remove, **options):
        user = User.objects.filter(email=normalize_email(email)).first()
        if user is None:
            raise CommandError(f"No account with the email {email}. Register it first.")
        user.is_staff = not remove
        if remove:
            user.is_superuser = False
        user.save(update_fields=["is_staff", "is_superuser"])
        role = "a learner" if remove else "an admin"
        self.stdout.write(self.style.SUCCESS(f"{user.email} is now {role}."))
