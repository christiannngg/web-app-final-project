from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone


def normalize_email(email: str) -> str:
    """Emails are the login identifier, so we compare and store them case-insensitively."""
    return (email or "").strip().lower()


class UserManager(BaseUserManager):
    use_in_migrations = True

    def get_by_natural_key(self, email):
        return self.get(email=normalize_email(email))

    def create_user(self, email, password=None, **extra_fields):
        email = normalize_email(email)
        if not email:
            raise ValueError("An email address is required.")
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        if not (extra_fields["is_staff"] and extra_fields["is_superuser"]):
            raise ValueError("A superuser must have is_staff=True and is_superuser=True.")
        return self.create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    """Email-based account. Display name, avatar and preferences live on Profile (S1-3)."""

    email = models.EmailField("email address", unique=True)
    is_staff = models.BooleanField(default=False, help_text="Can moderate and use the admin.")
    is_active = models.BooleanField(default=True)
    date_joined = models.DateTimeField(default=timezone.now)

    objects = UserManager()

    USERNAME_FIELD = "email"
    EMAIL_FIELD = "email"
    REQUIRED_FIELDS: list[str] = []

    class Meta:
        constraints = [
            models.UniqueConstraint(Lower("email"), name="accounts_user_email_ci_unique"),
        ]

    def __str__(self):
        return self.email

    def clean(self):
        super().clean()
        self.email = normalize_email(self.email)

    def save(self, *args, **kwargs):
        self.email = normalize_email(self.email)
        super().save(*args, **kwargs)


DAILY_GOAL_DEFAULT = 20
DAILY_GOAL_MIN = 1
DAILY_GOAL_MAX = 500
REMINDER_HOUR_DEFAULT = 18  # 6 pm, in the person's own timezone
DISPLAY_NAME_MAX_LENGTH = 50


class Profile(models.Model):
    """Everything about a person that isn't needed to log them in."""

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    display_name = models.CharField(max_length=DISPLAY_NAME_MAX_LENGTH, blank=True)
    # An IANA name such as "America/Los_Angeles". The browser's guess is saved at first sign-up.
    timezone = models.CharField(max_length=64, default="UTC")
    daily_goal = models.PositiveSmallIntegerField(
        default=DAILY_GOAL_DEFAULT,
        validators=[MinValueValidator(DAILY_GOAL_MIN), MaxValueValidator(DAILY_GOAL_MAX)],
        help_text="Cards to study each day.",
    )
    # Email reminders are opt-in. The hour (0 to 23) is on the person's own clock, in `timezone`.
    reminder_enabled = models.BooleanField(default=False)
    reminder_hour = models.PositiveSmallIntegerField(
        default=REMINDER_HOUR_DEFAULT,
        validators=[MaxValueValidator(23)],
        help_text="Local hour of day to be reminded, 0 to 23.",
    )
    # The person's local date of the last reminder, so one is never sent twice in a day.
    last_reminder_on = models.DateField(null=True, blank=True, editable=False)
    # The picture itself: a 256 px WebP, re-encoded by the server (see avatars.py). Kept in the
    # database so the app needs no separate file storage.
    avatar = models.BinaryField(null=True, blank=True, editable=False)
    avatar_updated_at = models.DateTimeField(null=True, blank=True, editable=False)

    def __str__(self):
        return f"Profile of {self.user}"

    @property
    def has_avatar(self) -> bool:
        return self.avatar_updated_at is not None


def profile_for(user: User) -> Profile:
    """The user's profile. Accounts made before profiles existed get theirs on first use."""
    cached = getattr(user, "_profile_cache", None)
    if cached is not None:
        return cached
    profile, _ = Profile.objects.get_or_create(user=user)
    user._profile_cache = profile
    return profile
