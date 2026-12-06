import re
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from io import StringIO
from urllib.parse import parse_qs, unquote, urlparse

import pytest
from django.core import mail, signing
from django.core.management import call_command
from django.core.management.base import CommandError
from rest_framework.test import APIClient

from apps.accounts.models import Profile, User, profile_for
from apps.study import reminders
from apps.study.models import ReviewLog

from .conftest import make_deck, review, set_timezone

pytestmark = pytest.mark.django_db
UTC = dt_timezone.utc  # noqa: UP017
# Monday 7 Dec 2026, 18:30 UTC: 6:30 pm in London (winter), 10:30 am in Los Angeles.
EVENING = datetime(2026, 12, 7, 18, 30, tzinfo=UTC)
UNSUBSCRIBE = "/api/reminders/unsubscribe/"


def opt_in(user, hour=18, tz="UTC", goal=20):
    profile = profile_for(user)
    profile.reminder_enabled = True
    profile.reminder_hour = hour
    profile.timezone = tz
    profile.daily_goal = goal
    profile.save()
    return profile


def run(now=EVENING, **options):
    out = StringIO()
    call_command("send_reminders", now=now.isoformat(), stdout=out, **options)
    return out.getvalue()


@pytest.fixture
def studier(user):
    make_deck(user, "Spanish", 5)
    return user


def test_an_opted_in_person_with_cards_waiting_gets_one_email(studier):
    opt_in(studier)

    out = run()

    assert "1 sent" in out
    assert len(mail.outbox) == 1
    message = mail.outbox[0]
    assert message.to == ["learner@example.com"]
    assert message.subject == "5 cards waiting for you"
    assert "5 cards new to learn" in message.body
    assert "Your goal is 20 cards a day." in message.body
    assert "/study" in message.body


def test_nobody_is_emailed_unless_they_opted_in(studier):
    run()
    assert mail.outbox == []


def test_nothing_is_sent_before_the_persons_reminder_hour(studier):
    opt_in(studier, hour=19)

    assert "0 sent" in run()
    assert mail.outbox == []


def test_the_hour_is_on_the_persons_own_clock(studier):
    opt_in(studier, hour=10, tz="America/Los_Angeles")

    run()  # 18:30 UTC is 10:30 in Los Angeles

    assert len(mail.outbox) == 1


def test_a_person_in_another_timezone_waits_for_their_own_hour(studier):
    opt_in(studier, hour=18, tz="America/Los_Angeles")  # it is only 10:30 there

    run()
    assert mail.outbox == []

    run(now=EVENING + timedelta(hours=8))  # 02:30 UTC next day = 18:30 in Los Angeles
    assert len(mail.outbox) == 1


def test_at_most_one_email_a_day_however_often_it_runs(studier):
    opt_in(studier)

    run()
    run(now=EVENING + timedelta(hours=1))
    run(now=EVENING + timedelta(hours=2))

    assert len(mail.outbox) == 1
    assert Profile.objects.get(user=studier).last_reminder_on == EVENING.date()


def test_and_again_the_next_day(studier):
    opt_in(studier)

    run()
    run(now=EVENING + timedelta(days=1))

    assert len(mail.outbox) == 2


def test_the_day_is_the_persons_day_not_utc(studier):
    opt_in(studier, hour=22, tz="America/Los_Angeles")  # 22:00 LA = 06:00 UTC the next day
    first = datetime(2026, 12, 8, 6, 30, tzinfo=UTC)  # Dec 7, 22:30 in LA
    run(now=first)
    run(now=first + timedelta(hours=12))  # Dec 8, 10:30 in LA: before their hour again

    assert len(mail.outbox) == 1
    assert Profile.objects.get(user=studier).last_reminder_on.isoformat() == "2026-12-07"


def test_a_missed_reminder_catches_up_for_a_few_hours_and_then_is_skipped(studier):
    opt_in(studier, hour=8)

    run(now=datetime(2026, 12, 7, 12, 30, tzinfo=UTC))  # four hours late
    assert mail.outbox == []

    run(now=datetime(2026, 12, 7, 11, 30, tzinfo=UTC))  # three hours late
    assert len(mail.outbox) == 1


def test_a_late_evening_reminder_hour_works(studier):
    opt_in(studier, hour=23)

    run(now=datetime(2026, 12, 7, 23, 30, tzinfo=UTC))

    assert len(mail.outbox) == 1


def test_no_email_when_the_goal_is_already_met(studier, clock):
    opt_in(studier, goal=2)
    clock.now = EVENING
    client = APIClient()
    client.force_authenticate(studier)
    card = studier.decks.first().cards.first()
    review(client, card, 4)
    review(client, card, 4)

    run()

    assert mail.outbox == []


def test_a_partly_met_goal_is_mentioned(studier, clock):
    opt_in(studier, goal=5)
    clock.now = EVENING
    client = APIClient()
    client.force_authenticate(studier)
    review(client, studier.decks.first().cards.first(), 4)

    run()

    assert "4 cards to go" in mail.outbox[0].body
    assert "4 cards waiting" in mail.outbox[0].subject


def test_no_email_when_there_is_nothing_to_study(user):
    opt_in(user)  # no decks at all

    run()

    assert mail.outbox == []


def test_cards_due_for_review_are_counted_too(user, clock):
    make_deck(user, "Deck", 3)
    opt_in(user)
    client = APIClient()
    client.force_authenticate(user)
    cards = list(user.decks.first().cards.all())
    clock.now = EVENING - timedelta(days=3)
    for card in cards[:2]:
        review(client, card, 4)  # due again on the 5th

    run()

    body = mail.outbox[0].body
    assert "2 cards due for review and 1 card new to learn" in body
    assert mail.outbox[0].subject == "3 cards waiting for you"


def test_each_person_gets_only_their_own_numbers(user):
    make_deck(user, "Mine", 2)
    other = User.objects.create_user("other@example.com", "correct-horse-battery-staple")
    make_deck(other, "Theirs", 7)
    opt_in(user)
    opt_in(other)

    run()

    by_address = {m.to[0]: m for m in mail.outbox}
    assert by_address["learner@example.com"].subject == "2 cards waiting for you"
    assert by_address["other@example.com"].subject == "7 cards waiting for you"


def test_inactive_accounts_are_left_alone(studier):
    opt_in(studier)
    studier.is_active = False
    studier.save()

    run()

    assert mail.outbox == []


def test_a_dry_run_sends_nothing_and_changes_nothing(studier):
    opt_in(studier)

    out = run(dry_run=True)

    assert "1 would be sent" in out
    assert mail.outbox == []
    assert Profile.objects.get(user=studier).last_reminder_on is None


def test_a_failed_send_is_retried_on_the_next_run_and_does_not_block_others(user, monkeypatch):
    make_deck(user, "Mine", 2)
    other = User.objects.create_user("other@example.com", "correct-horse-battery-staple")
    make_deck(other, "Theirs", 2)
    opt_in(user)
    opt_in(other)
    real_send = reminders.EmailMessage.send

    def flaky(self, *args, **kwargs):
        if self.to == ["learner@example.com"]:
            raise OSError("mail server down")
        return real_send(self, *args, **kwargs)

    monkeypatch.setattr(reminders.EmailMessage, "send", flaky)
    with pytest.raises(CommandError, match="could not be sent"):
        run()
    assert [m.to[0] for m in mail.outbox] == ["other@example.com"]
    assert (
        Profile.objects.get(user=user).last_reminder_on is None
    )  # not marked, so it is tried again

    monkeypatch.undo()
    run(now=EVENING + timedelta(hours=1))
    assert sorted(m.to[0] for m in mail.outbox) == ["learner@example.com", "other@example.com"]


def test_a_bad_now_is_a_clear_error():
    with pytest.raises(CommandError, match="Could not read"):
        call_command("send_reminders", now="tomorrow-ish")


def test_the_email_has_an_unsubscribe_link_that_works(studier):
    opt_in(studier)
    run()
    message = mail.outbox[0]

    link = re.search(r"https?://\S+/unsubscribe\?token=\S+", message.body).group(0)
    token = parse_qs(urlparse(link).query)["token"][0]
    assert reminders.user_for_token(token) == studier
    header = message.extra_headers["List-Unsubscribe"]
    assert header.startswith("<") and "/api/reminders/unsubscribe/?token=" in header
    assert message.extra_headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"

    res = APIClient().post(UNSUBSCRIBE, {"token": unquote(token)}, format="json")

    assert res.status_code == 200 and res.json() == {"unsubscribed": True}
    assert Profile.objects.get(user=studier).reminder_enabled is False


def test_one_click_unsubscribe_from_a_mail_app(studier):
    opt_in(studier)

    res = APIClient().post(f"{UNSUBSCRIBE}?token={reminders.unsubscribe_token(studier)}")

    assert res.status_code == 200
    assert Profile.objects.get(user=studier).reminder_enabled is False


def test_unsubscribing_twice_is_fine_and_touches_nothing_else(studier):
    profile = opt_in(studier, hour=7, tz="Europe/London", goal=33)
    token = reminders.unsubscribe_token(studier)

    for _ in range(2):
        assert APIClient().post(UNSUBSCRIBE, {"token": token}, format="json").status_code == 200

    profile.refresh_from_db()
    assert (profile.reminder_enabled, profile.reminder_hour) == (False, 7)
    assert (profile.timezone, profile.daily_goal) == ("Europe/London", 33)


@pytest.mark.parametrize(
    "token",
    ["", "garbage", "a" * 600, "eyJ1c2VyIjoxfQ:1abc:tampered"],
)
def test_bad_tokens_are_refused_without_saying_why(studier, token):
    opt_in(studier)

    res = APIClient().post(UNSUBSCRIBE, {"token": token}, format="json")

    assert res.status_code == 400
    assert "not valid" in str(res.json())
    assert Profile.objects.get(user=studier).reminder_enabled is True


def test_a_token_for_something_else_cannot_unsubscribe_anyone(studier):
    opt_in(studier)
    forged = signing.dumps({"user": studier.pk}, salt="some.other.salt")

    assert APIClient().post(UNSUBSCRIBE, {"token": forged}, format="json").status_code == 400
    assert Profile.objects.get(user=studier).reminder_enabled is True


def test_an_old_link_stops_working_after_a_year(studier, monkeypatch):
    token = reminders.unsubscribe_token(studier)
    monkeypatch.setattr(reminders, "TOKEN_MAX_AGE", -1)

    assert reminders.user_for_token(token) is None


def test_a_link_for_a_deleted_account_is_just_invalid(studier):
    token = reminders.unsubscribe_token(studier)
    studier.delete()

    assert APIClient().post(UNSUBSCRIBE, {"token": token}, format="json").status_code == 400


def test_opening_the_link_does_not_unsubscribe(studier):
    opt_in(studier)
    token = reminders.unsubscribe_token(studier)

    assert APIClient().get(f"{UNSUBSCRIBE}?token={token}").status_code == 405
    assert Profile.objects.get(user=studier).reminder_enabled is True


def test_unsubscribing_is_rate_limited_per_address(studier):
    codes = [
        APIClient().post(UNSUBSCRIBE, {"token": "junk"}, format="json").status_code
        for _ in range(22)
    ]

    assert codes[:20] == [400] * 20
    assert 429 in codes[20:]


def test_the_reminder_does_not_touch_review_history(studier):
    opt_in(studier)
    run()
    assert ReviewLog.objects.count() == 0
    set_timezone(studier, "UTC")
