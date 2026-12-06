"""Daily email reminders: who gets one, what it says, and the unsubscribe link inside it.

`send_reminders` (a management command) is meant to run every hour. Each person has a reminder
hour on their own clock, so one run only reaches the people whose hour has passed. A person is
emailed at most once per local day, and only when there is something worth coming back for.
"""

import logging
from dataclasses import dataclass
from datetime import date, datetime
from urllib.parse import quote
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core import signing
from django.core.mail import EmailMessage

from apps.accounts.models import Profile, User

from .clock import day_bounds
from .models import ReviewLog
from .queue import study_queue

logger = logging.getLogger(__name__)

# If the job was down at someone's hour, it can still catch up for a few hours. After that the
# reminder is skipped for the day rather than arriving at an odd time (or at 11 pm).
CATCH_UP_HOURS = 3
TOKEN_SALT = "flashcards.reminder-unsubscribe"
TOKEN_MAX_AGE = 60 * 60 * 24 * 365  # an old email's link keeps working for a year


@dataclass
class Reminder:
    user: User
    local_date: date
    due: int
    new: int
    reviewed_today: int
    goal: int

    @property
    def to_study(self) -> int:
        return self.due + self.new


def unsubscribe_token(user: User) -> str:
    """A signed, tamper-proof token naming one account. It needs no login: it is in an email."""
    return signing.dumps({"user": user.pk}, salt=TOKEN_SALT, compress=True)


def user_for_token(token: str) -> User | None:
    try:
        data = signing.loads(token, salt=TOKEN_SALT, max_age=TOKEN_MAX_AGE)
        return User.objects.filter(pk=int(data["user"])).first()
    except (signing.BadSignature, KeyError, TypeError, ValueError):
        return None


def is_time_to_remind(profile: Profile, now: datetime) -> tuple[bool, date, ZoneInfo]:
    """Whether the person's reminder hour has come (and not gone) on their own clock."""
    from .clock import user_zone

    tz = user_zone(profile.user)
    local = now.astimezone(tz)
    due_time = 0 <= local.hour - profile.reminder_hour <= CATCH_UP_HOURS
    return due_time and profile.last_reminder_on != local.date(), local.date(), tz


def build_reminder(profile: Profile, now: datetime) -> Reminder | None:
    """The reminder for this person right now, or None if they should not get one."""
    ready, local_date, tz = is_time_to_remind(profile, now)
    if not ready:
        return None
    user = profile.user
    start, end = day_bounds(now, tz)
    reviewed = ReviewLog.objects.filter(
        user=user, reviewed_at__gte=start, reviewed_at__lt=end
    ).count()
    if reviewed >= profile.daily_goal:
        return None  # nothing to nag about
    queue = study_queue(user, now, limit=1)
    reminder = Reminder(
        user=user,
        local_date=local_date,
        due=queue.due_count,
        new=queue.new_count,
        reviewed_today=reviewed,
        goal=profile.daily_goal,
    )
    return reminder if reminder.to_study > 0 else None


def unsubscribe_urls(user: User) -> tuple[str, str]:
    """(the page a person clicks, the API address a mail app can POST to in one step)."""
    token = quote(unsubscribe_token(user), safe="")
    page = f"{settings.FRONTEND_URL}/unsubscribe?token={token}"
    one_click = f"{settings.FRONTEND_URL}/api/reminders/unsubscribe/?token={token}"
    return page, one_click


def _cards(n: int, word: str = "card") -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def build_message(reminder: Reminder) -> EmailMessage:
    page, one_click = unsubscribe_urls(reminder.user)
    left = max(0, reminder.goal - reminder.reviewed_today)
    lines = ["Hi,", ""]
    parts = []
    if reminder.due:
        parts.append(f"{_cards(reminder.due)} due for review")
    if reminder.new:
        parts.append(f"{_cards(reminder.new)} new to learn")
    lines.append("You have " + " and ".join(parts) + " today.")
    lines.append(
        f"Your goal is {_cards(reminder.goal)} a day; {_cards(left)} to go."
        if reminder.reviewed_today
        else f"Your goal is {_cards(reminder.goal)} a day."
    )
    lines += [
        "",
        f"Study now: {settings.FRONTEND_URL}/study",
        "",
        "You are getting this because you turned on daily reminders. To stop them:",
        page,
        f"(or change the setting any time at {settings.FRONTEND_URL}/account)",
    ]
    message = EmailMessage(
        subject=f"{_cards(reminder.to_study)} waiting for you",
        body="\n".join(lines),
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[reminder.user.email],
        headers={
            "List-Unsubscribe": f"<{one_click}>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
    )
    return message


@dataclass
class Outcome:
    sent: int = 0
    skipped: int = 0
    failed: int = 0
    dry_run_would_send: int = 0


def send_reminders(now: datetime, *, dry_run: bool = False) -> Outcome:
    """Email everyone who is due a reminder. Safe to run again, or twice at once."""
    outcome = Outcome()
    profiles = Profile.objects.filter(reminder_enabled=True, user__is_active=True).select_related(
        "user"
    )
    for profile in profiles.iterator():
        reminder = build_reminder(profile, now)
        if reminder is None:
            outcome.skipped += 1
            continue
        if dry_run:
            outcome.dry_run_would_send += 1
            continue
        # Claim today first, atomically: a second run (or a second server) that gets here after
        # us finds the day taken and sends nothing.
        claimed = (
            Profile.objects.filter(pk=profile.pk)
            .exclude(last_reminder_on=reminder.local_date)
            .update(last_reminder_on=reminder.local_date)
        )
        if not claimed:
            outcome.skipped += 1
            continue
        try:
            build_message(reminder).send()
            outcome.sent += 1
        except Exception:  # one bad address or mail hiccup must not stop everyone else's
            logger.exception("Could not send a reminder to user %s", profile.user_id)
            Profile.objects.filter(pk=profile.pk).update(last_reminder_on=profile.last_reminder_on)
            outcome.failed += 1
    return outcome
