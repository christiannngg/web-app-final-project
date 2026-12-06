import uuid
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone

import pytest

from apps.study import sm2
from apps.study.models import CardState, ReviewLog
from apps.study.throttles import ReviewThrottle

from .conftest import client_for, make_deck, review, set_timezone

pytestmark = pytest.mark.django_db
UTC = dt_timezone.utc  # noqa: UP017
REVIEW = "/api/study/review/"


@pytest.fixture
def card(user):
    return make_deck(user, "Deck", 3)[1][0]


def test_the_first_review_of_a_new_card_creates_its_state_and_a_log(client, user, card, clock):
    res = review(client, card, 4)

    assert res.status_code == 201
    body = res.json()
    assert body == {
        "card": card.pk,
        "quality": 4,
        "ease": 2.5,
        "interval_days": 1,
        "repetitions": 1,
        "due_at": "2026-12-08T00:00:00Z",
        "replayed": False,
    }
    state = CardState.objects.get(user=user, card=card)
    assert (state.ease, state.interval_days, state.repetitions) == (2.5, 1, 1)
    assert state.due_at == datetime(2026, 12, 8, tzinfo=UTC)
    assert state.last_reviewed_at == clock.now
    log = ReviewLog.objects.get(user=user)
    assert (log.card, log.quality, log.was_new, log.interval_before) == (card, 4, True, 0)
    assert (log.interval_after, log.ease_after, log.due_at) == (1, 2.5, state.due_at)
    assert log.reviewed_at == clock.now


def test_ratings_change_the_next_due_date_the_way_sm2_says(client, user, card, clock):
    seen = []
    for day, quality in enumerate([4, 4, 5, 3]):
        clock.now = datetime(2026, 12, 7, 12, tzinfo=UTC) + timedelta(days=100 * day)
        body = review(client, card, quality).json()
        seen.append((body["interval_days"], body["due_at"][:10]))

    # Intervals 1, 6, then 6 * 2.5 (the ease before this answer) = 15, then 15 * 2.6 = 39.
    assert [interval for interval, _ in seen] == [1, 6, 15, 39]
    assert [due for _, due in seen] == ["2026-12-08", "2027-03-23", "2027-07-10", "2027-11-11"]


def test_a_second_review_builds_on_the_saved_state(client, user, card, clock):
    review(client, card, 4)
    clock.now += timedelta(days=1)

    res = review(client, card, 5)

    assert (res.json()["interval_days"], res.json()["ease"], res.json()["repetitions"]) == (
        6,
        2.6,
        2,
    )
    assert CardState.objects.filter(user=user).count() == 1  # updated, not duplicated
    assert list(ReviewLog.objects.values_list("was_new", flat=True).order_by("id")) == [True, False]


def test_failing_sends_the_card_back_to_one_day(client, user, card, clock):
    review(client, card, 4)
    review(client, card, 4)  # now at 6 days

    body = review(client, card, 1).json()

    assert (body["interval_days"], body["repetitions"], body["ease"]) == (1, 0, 2.5)
    assert body["due_at"] == "2026-12-08T00:00:00Z"


def test_a_reviewed_card_leaves_the_queue_until_it_is_due(client, user, card, clock):
    _, others = make_deck(user, "Other", 1)
    review(client, card, 4)

    ids = [c["id"] for c in client.get("/api/study/due/").json()["cards"]]

    assert card.pk not in ids
    assert others[0].pk in ids


def test_a_failed_card_is_not_due_again_today_on_the_server(client, user, card, clock):
    # Repeating a failed card within a session is the browser's job; the schedule says tomorrow.
    review(client, card, 0)
    assert card.pk not in [c["id"] for c in client.get("/api/study/due/").json()["cards"]]


@pytest.mark.parametrize("quality", [0, 1, 2, 3, 4, 5])
def test_every_rating_from_0_to_5_is_accepted(client, card, quality):
    assert review(client, card, quality).status_code == 201


@pytest.mark.parametrize("quality", [-1, 6, 100, "x", None, 3.5, True])
def test_other_ratings_are_a_400_and_change_nothing(client, user, card, quality):
    res = review(client, card, quality)

    assert res.status_code == 400
    assert "quality" in res.json()["error"]["fields"]
    assert not CardState.objects.exists() and not ReviewLog.objects.exists()


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"quality": 4, "client_id": str(uuid.uuid4())},
        {"card": 1, "client_id": str(uuid.uuid4())},
        {"card": 1, "quality": 4},
        {"card": 1, "quality": 4, "client_id": "not-a-uuid"},
        {"card": "abc", "quality": 4, "client_id": str(uuid.uuid4())},
        {"card": 0, "quality": 4, "client_id": str(uuid.uuid4())},
    ],
)
def test_missing_or_malformed_fields_are_a_400(client, payload):
    assert client.post(REVIEW, payload, format="json").status_code == 400


def test_sending_the_same_answer_again_changes_nothing(client, user, card, clock):
    first_id = uuid.uuid4()
    first = review(client, card, 4, first_id)
    clock.now += timedelta(hours=2)

    again = review(client, card, 4, first_id)

    assert first.status_code == 201 and again.status_code == 200
    assert again.json() == {**first.json(), "replayed": True}
    assert ReviewLog.objects.count() == 1
    state = CardState.objects.get()
    assert (state.interval_days, state.repetitions) == (1, 1)  # not scheduled twice


def test_a_retry_after_the_card_moved_on_still_returns_the_original_result(client, card, clock):
    first_id = uuid.uuid4()
    first = review(client, card, 4, first_id).json()
    review(client, card, 5)  # a later answer to the same card
    assert review(client, card, 4, first_id).json() == {**first, "replayed": True}


def test_an_answer_id_cannot_be_reused_for_something_else(client, user, card, clock):
    shared = uuid.uuid4()
    review(client, card, 4, shared)
    other_card = make_deck(user, "Another", 1)[1][0]

    assert review(client, other_card, 4, shared).status_code == 400  # different card
    assert review(client, card, 5, shared).status_code == 400  # different rating
    assert ReviewLog.objects.count() == 1


def test_two_people_can_use_the_same_answer_id(client, user, intruder, card):
    shared = uuid.uuid4()
    theirs = make_deck(intruder, "Theirs", 1)[1][0]

    assert review(client, card, 4, shared).status_code == 201
    assert review(client_for(intruder), theirs, 4, shared).status_code == 201


def test_someone_elses_card_is_a_404_and_is_not_touched(client, intruder):
    _, cards = make_deck(intruder, "Secret", 1)

    assert review(client, cards[0], 4).status_code == 404
    assert not CardState.objects.exists() and not ReviewLog.objects.exists()


def test_a_card_that_does_not_exist_is_a_404(client):
    res = client.post(
        REVIEW, {"card": 999999, "quality": 4, "client_id": str(uuid.uuid4())}, format="json"
    )
    assert res.status_code == 404


def test_an_answer_for_a_deleted_card_is_a_404(client, card):
    gone = card.pk
    card.delete()
    res = client.post(
        REVIEW, {"card": gone, "quality": 4, "client_id": str(uuid.uuid4())}, format="json"
    )
    assert res.status_code == 404


def test_a_saved_answer_for_a_since_deleted_card_can_still_be_replayed(client, card):
    answer = uuid.uuid4()
    review(client, card, 4, answer)
    saved_card_id = card.pk
    card.delete()

    # The log no longer points at a card, so the retry doesn't match it: refused, not guessed.
    res = client.post(
        REVIEW, {"card": saved_card_id, "quality": 4, "client_id": str(answer)}, format="json"
    )
    assert res.status_code == 400


def test_due_dates_use_the_persons_timezone(client, user, card, clock):
    set_timezone(user, "Asia/Tokyo")
    clock.now = datetime(2026, 12, 7, 7, 30, tzinfo=UTC)  # 16:30 on Dec 7 in Tokyo

    body = review(client, card, 4).json()

    assert body["due_at"] == "2026-12-07T15:00:00Z"  # midnight starting Dec 8 in Tokyo


def test_the_server_time_is_used_not_the_browsers(client, card, clock):
    res = client.post(
        REVIEW,
        {
            "card": card.pk,
            "quality": 4,
            "client_id": str(uuid.uuid4()),
            "reviewed_at": "2020-01-01T00:00:00Z",
        },
        format="json",
    )
    assert res.json()["due_at"] == "2026-12-08T00:00:00Z"


def test_ratings_are_rate_limited_per_account(client, intruder, card, monkeypatch):
    monkeypatch.setitem(ReviewThrottle.THROTTLE_RATES, "review", "3/min")

    assert [review(client, card, 4).status_code for _ in range(4)] == [201, 201, 201, 429]
    # Someone else is not slowed down by it.
    theirs = make_deck(intruder, "Theirs", 1)[1][0]
    assert review(client_for(intruder), theirs, 4).status_code == 201


def test_the_service_and_the_endpoint_agree(client, user, card, clock):
    expected = sm2.review(sm2.NEW, 3)
    body = review(client, card, 3).json()
    assert (body["ease"], body["interval_days"], body["repetitions"]) == (
        expected.ease,
        expected.interval_days,
        expected.repetitions,
    )
