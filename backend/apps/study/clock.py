"""A person's day. "Due today" means before their next midnight, wherever they are."""

from datetime import datetime, time, timedelta
from datetime import timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from apps.accounts.models import profile_for

UTC = dt_timezone.utc  # noqa: UP017 (the project supports Python 3.10)


def user_zone(user) -> ZoneInfo:
    """The timezone saved on the person's profile (UTC if it is somehow unusable)."""
    name = profile_for(user).timezone
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return ZoneInfo("UTC")


def day_bounds(now: datetime, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """The start of the local day containing `now` and the start of the next one, both in UTC.

    The gap between them is 23 or 25 hours on the two days a year the clocks change.
    """
    today = now.astimezone(tz).date()
    start = datetime.combine(today, time.min, tzinfo=tz).astimezone(UTC)
    end = datetime.combine(today + timedelta(days=1), time.min, tzinfo=tz).astimezone(UTC)
    return start, end
