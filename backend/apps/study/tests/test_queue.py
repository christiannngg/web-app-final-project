from datetime import datetime, timedelta
from datetime import timezone as dt_timezone

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.study.models import CardState, ReviewLog
from apps.study.queue import NEW_CARDS_PER_DAY

from .conftest import client_for, make_deck, review, set_timezone

pytestmark = pytest.mark.django_db
UTC = dt_timezone.utc  # noqa: UP017
DUE = "/api/study/due/"


def ids(res):
    return [card["id"] for card in res.json()["cards"]]


def give_state(user, card, due_at, *, interval=6, repetitions=2, ease=2.5):
    return CardState.objects.create(
        user=user,
        card=card,
        ease=ease,
        interval_days=interval,
        repetitions=repetitions,
        due_at=due_at,
        last_reviewed_at=due_at - timedelta(days=interval),
    )


def test_a_person_with_no_decks_gets_an_empty_queue(client, clock):
    body = client.get(DUE).json()

    assert body["cards"] == []
    assert body["counts"] == {
        "due": 0,
        "new": 0,
        "total_cards": 0,
        "new_introduced_today": 0,
        "new_per_day": 20,
    }
    assert body["next_due_at"] is None
    assert body["timezone"] == "UTC"


def test_new_cards_come_in_deck_order(client, user, clock):
    deck_a, cards_a = make_deck(user, "A", 2)
    deck_b, cards_b = make_deck(user, "B", 2)

    res = client.get(DUE)

    assert ids(res) == [c.pk for c in cards_a + cards_b]
    first = res.json()["cards"][0]
    assert first == {
        "id": cards_a[0].pk,
        "deck": deck_a.pk,
        "deck_title": "A",
        "front": "A front 1",
        "back": "back 1",
        "hint": "",
        "is_new": True,
        "due_at": None,
    }


def test_due_cards_come_first_and_the_most_overdue_is_first(client, user, clock):
    _, cards = make_deck(user, "Deck", 5)
    give_state(user, cards[3], datetime(2026, 12, 5, tzinfo=UTC))
    give_state(user, cards[1], datetime(2026, 12, 1, tzinfo=UTC))
    give_state(user, cards[2], datetime(2026, 12, 7, tzinfo=UTC))  # due from this morning

    res = client.get(DUE)

    # Overdue first (Dec 1, then Dec 5, then Dec 7), then the two cards never studied.
    assert ids(res) == [cards[1].pk, cards[3].pk, cards[2].pk, cards[0].pk, cards[4].pk]
    assert [c["is_new"] for c in res.json()["cards"]] == [False, False, False, True, True]
    assert res.json()["cards"][0]["due_at"] == "2026-12-01T00:00:00Z"
    assert res.json()["counts"]["due"] == 3


def test_a_card_due_tomorrow_is_not_in_the_queue(client, user, clock):
    _, cards = make_deck(user, "Deck", 1)
    give_state(user, cards[0], datetime(2026, 12, 8, tzinfo=UTC))

    body = client.get(DUE).json()

    assert body["cards"] == []
    assert body["counts"]["due"] == 0
    assert body["next_due_at"] == "2026-12-08T00:00:00Z"  # come back then


def test_due_today_follows_the_persons_timezone(client, user, clock):
    set_timezone(user, "America/Los_Angeles")
    _, cards = make_deck(user, "Deck", 1)
    # 23:30 on Dec 6 in Los Angeles. Midnight starting Dec 7 is 08:00 UTC, half an hour away.
    clock.now = datetime(2026, 12, 7, 7, 30, tzinfo=UTC)
    give_state(user, cards[0], datetime(2026, 12, 7, 8, 0, tzinfo=UTC))

    assert client.get(DUE).json()["cards"] == []  # still Dec 6 for this person

    clock.now = datetime(2026, 12, 7, 8, 1, tzinfo=UTC)  # now 00:01 on Dec 7
    assert ids(client.get(DUE)) == [cards[0].pk]


def test_the_same_card_is_due_for_a_person_further_east(client, user, clock):
    set_timezone(user, "Asia/Tokyo")
    _, cards = make_deck(user, "Deck", 1)
    clock.now = datetime(2026, 12, 7, 7, 30, tzinfo=UTC)  # already 16:30 on Dec 7 in Tokyo
    give_state(user, cards[0], datetime(2026, 12, 7, 8, 0, tzinfo=UTC))  # later today, UTC

    assert ids(client.get(DUE)) == [cards[0].pk]  # Tokyo's day ends at 15:00 UTC


def test_new_cards_stop_at_the_daily_cap(client, user, clock):
    make_deck(user, "Big", NEW_CARDS_PER_DAY + 5)

    body = client.get(DUE).json()

    assert len(body["cards"]) == NEW_CARDS_PER_DAY
    assert body["counts"]["new"] == NEW_CARDS_PER_DAY
    assert NEW_CARDS_PER_DAY == 20


def test_new_cards_studied_today_use_up_the_cap(client, user, clock):
    _, cards = make_deck(user, "Big", 25)
    for card in cards[:18]:
        assert review(client, card, 4).status_code == 201

    body = client.get(DUE).json()

    assert body["counts"]["new_introduced_today"] == 18
    assert [c["id"] for c in body["cards"]] == [cards[18].pk, cards[19].pk]  # 2 left today


def test_when_the_cap_is_reached_the_queue_is_empty_and_resets_at_local_midnight(
    client, user, clock
):
    set_timezone(user, "America/Los_Angeles")
    clock.now = datetime(2026, 12, 7, 20, 0, tzinfo=UTC)  # noon in Los Angeles
    _, cards = make_deck(user, "Big", 25)
    for card in cards[:20]:
        review(client, card, 4)

    body = client.get(DUE).json()

    assert body["cards"] == []
    assert body["counts"]["new"] == 0
    # Dec 8 at 00:00 in Los Angeles. The reviewed cards are due then too, so it is the earliest.
    assert body["next_due_at"] == "2026-12-08T08:00:00Z"

    clock.now = datetime(2026, 12, 8, 9, 0, tzinfo=UTC)  # the next day
    next_day = client.get(DUE).json()
    assert len(next_day["cards"]) == 25  # the 20 now due, plus the 5 that are left, new
    assert next_day["counts"]["new_introduced_today"] == 0


def test_the_cap_counts_new_cards_across_all_decks_even_when_studying_one(client, user, clock):
    deck_a, cards_a = make_deck(user, "A", 15)
    deck_b, cards_b = make_deck(user, "B", 15)
    for card in cards_a[:15]:
        review(client, card, 4)

    body = client.get(DUE, {"deck": deck_b.pk}).json()

    assert [c["id"] for c in body["cards"]] == [c.pk for c in cards_b[:5]]  # 20 - 15 = 5 left


def test_a_card_first_reviewed_yesterday_does_not_count_today(client, user, clock):
    _, cards = make_deck(user, "Big", 25)
    clock.now = datetime(2026, 12, 6, 23, 59, tzinfo=UTC)
    for card in cards[:20]:
        review(client, card, 4)
    clock.now = datetime(2026, 12, 7, 0, 1, tzinfo=UTC)

    body = client.get(DUE).json()

    assert body["counts"]["new_introduced_today"] == 0
    assert len(body["cards"]) == 20 + 5  # all twenty are due again, and 5 new


def test_limit_applies_to_the_whole_queue_reviews_first(client, user, clock):
    _, cards = make_deck(user, "Deck", 6)
    give_state(user, cards[0], datetime(2026, 12, 3, tzinfo=UTC))
    give_state(user, cards[1], datetime(2026, 12, 4, tzinfo=UTC))

    res = client.get(DUE, {"limit": 3})

    assert ids(res) == [cards[0].pk, cards[1].pk, cards[2].pk]
    assert res.json()["counts"]["due"] == 2  # counts are not cut by the limit


@pytest.mark.parametrize("limit", ["0", "201", "-1", "abc", "5.5"])
def test_a_bad_limit_is_a_400(client, clock, limit):
    res = client.get(DUE, {"limit": limit})
    assert res.status_code == 400
    assert "limit" in res.json()["error"]["fields"]


def test_the_queue_can_be_limited_to_one_deck(client, user, clock):
    deck_a, cards_a = make_deck(user, "A", 2)
    make_deck(user, "B", 2)

    assert ids(client.get(DUE, {"deck": deck_a.pk})) == [c.pk for c in cards_a]


def test_someone_elses_deck_is_a_404(client, intruder, clock):
    deck, _ = make_deck(intruder, "Secret", 2)
    assert client.get(DUE, {"deck": deck.pk}).status_code == 404
    assert client.get(DUE, {"deck": 999999}).status_code == 404


def test_other_peoples_cards_never_appear(client, user, intruder, clock):
    make_deck(intruder, "Secret", 3)
    _, mine = make_deck(user, "Mine", 1)
    give_state(intruder, intruder.decks.first().cards.first(), datetime(2026, 12, 1, tzinfo=UTC))

    body = client.get(DUE).json()

    assert [c["id"] for c in body["cards"]] == [mine[0].pk]
    assert body["counts"]["total_cards"] == 1
    assert client_for(intruder).get(DUE).json()["counts"]["due"] == 1  # their own, only


def test_an_admin_sees_only_their_own_cards_too(user, intruder, clock):
    intruder.is_staff = True
    intruder.save()
    make_deck(user, "Learner deck", 3)

    assert client_for(intruder).get(DUE).json()["cards"] == []


def test_next_due_is_the_soonest_future_card(client, user, clock):
    _, cards = make_deck(user, "Deck", 3)
    give_state(user, cards[0], datetime(2026, 12, 12, tzinfo=UTC))
    give_state(user, cards[1], datetime(2026, 12, 9, tzinfo=UTC))
    give_state(user, cards[2], datetime(2026, 12, 20, tzinfo=UTC))

    body = client.get(DUE).json()

    assert body["cards"] == []
    assert body["counts"]["total_cards"] == 3
    assert body["next_due_at"] == "2026-12-09T00:00:00Z"


def test_next_due_is_left_out_while_there_is_something_to_study(client, user, clock):
    _, cards = make_deck(user, "Deck", 2)
    give_state(user, cards[0], datetime(2026, 12, 20, tzinfo=UTC))

    assert client.get(DUE).json()["next_due_at"] is None  # card 2 is new, so study that


def queries_for(client, **params):
    with CaptureQueriesContext(connection) as queries:
        res = client.get(DUE, params)
    assert res.status_code == 200
    return len(queries), res.json()


def test_the_number_of_queries_does_not_grow_with_the_number_of_cards(client, user, clock):
    set_timezone(user, "UTC")  # makes the profile now, so its one-time creation isn't counted
    deck, cards = make_deck(user, "Small", 4)
    give_state(user, cards[0], datetime(2026, 12, 1, tzinfo=UTC))
    small, _ = queries_for(client)

    for n in range(3):
        _, more = make_deck(user, f"Deck {n}", 20)
        for card in more[:10]:
            give_state(user, card, datetime(2026, 12, 1, tzinfo=UTC))
    big, body = queries_for(client, limit=100)

    assert big == small
    # 31 are due, and 33 never studied are waiting but only 20 may start today.
    assert len(body["cards"]) == 31 + 20


def test_deleting_a_card_removes_it_from_the_queue_but_not_its_history(client, user, clock):
    _, cards = make_deck(user, "Deck", 2)
    review(client, cards[0], 4)
    cards[0].delete()

    assert not CardState.objects.filter(user=user).exists()
    assert ReviewLog.objects.filter(user=user, card__isnull=True).count() == 1
    assert client.get(DUE).json()["counts"]["total_cards"] == 1


# --- Summary (counts per deck for the deck list) --------------------------------------------------


def test_the_summary_counts_due_and_new_per_deck(client, user, intruder, clock):
    deck_a, cards_a = make_deck(user, "A", 4)
    deck_b, _ = make_deck(user, "B", 2)
    make_deck(intruder, "Not mine", 9)
    give_state(user, cards_a[0], datetime(2026, 12, 1, tzinfo=UTC))
    give_state(user, cards_a[1], datetime(2026, 12, 30, tzinfo=UTC))

    body = client.get("/api/study/summary/").json()

    assert body["due"] == 1
    assert body["new"] == 4  # 2 + 2 never studied
    assert body["decks"] == [
        {"deck": deck_a.pk, "due": 1, "new": 2},
        {"deck": deck_b.pk, "due": 0, "new": 2},
    ]


def test_the_summary_caps_new_cards_in_total(client, user, clock):
    make_deck(user, "Big", 30)
    body = client.get("/api/study/summary/").json()
    assert body["new"] == NEW_CARDS_PER_DAY
    assert body["decks"][0]["new"] == 30  # the deck itself still has 30 unseen
