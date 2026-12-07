import pytest
from django.core import mail

from apps.decks.models import Deck
from apps.sharing.models import Notice, Report, Status

from .conftest import client_for, make_deck, share

pytestmark = pytest.mark.django_db

QUEUE = "/api/moderation/reports/"


def report_url(slug):
    return f"/api/decks/shared/{slug}/report/"


@pytest.fixture
def reported(shared, other):
    """A public deck with one open report from `other`."""
    deck, slug = shared
    res = client_for(other).post(report_url(slug), {"reason": "spam", "details": " buy now "})
    assert res.status_code == 201
    return deck, slug, Report.objects.get()


# ---- reporting ---------------------------------------------------------------------------------


def test_a_visitor_must_log_in_to_report(anon, shared):
    _, slug = shared

    assert anon.post(report_url(slug), {"reason": "spam"}).status_code == 401


def test_a_report_records_reason_reporter_and_status(reported, other):
    deck, _, report = reported

    assert (report.deck, report.reporter, report.reason) == (deck, other, "spam")
    assert report.status == Status.OPEN and report.details == "buy now"


def test_the_reason_must_be_one_of_the_list(shared, other):
    _, slug = shared

    for body in ({}, {"reason": "because"}, {"reason": ""}):
        res = client_for(other).post(report_url(slug), body)
        assert res.status_code == 400 and "reason" in res.json()["error"]["fields"]
    assert Report.objects.count() == 0


def test_details_are_length_limited(shared, other):
    _, slug = shared

    res = client_for(other).post(report_url(slug), {"reason": "other", "details": "x" * 501})

    assert res.status_code == 400


def test_reporting_twice_is_refused_until_the_first_is_dealt_with(reported, other, admin):
    _, slug, report = reported
    again = client_for(other).post(report_url(slug), {"reason": "spam"})
    assert again.status_code == 400 and "already reported" in again.content.decode()

    client_for(admin).post(f"{QUEUE}{report.pk}/dismiss/", {})

    assert client_for(other).post(report_url(slug), {"reason": "spam"}).status_code == 201


def test_you_cannot_report_your_own_deck(client, shared):
    _, slug = shared

    assert client.post(report_url(slug), {"reason": "spam"}).status_code == 400


def test_only_public_decks_can_be_reported(client, other, shared):
    deck, slug = shared
    client.delete(f"/api/decks/{deck.pk}/share/")

    assert client_for(other).post(report_url(slug), {"reason": "spam"}).status_code == 404
    assert client_for(other).post(report_url("nope"), {"reason": "spam"}).status_code == 404


def test_reporting_is_rate_limited(client, user, other):
    me = client_for(other)
    codes = []
    for n in range(12):
        deck = make_deck(user, f"D{n}")
        deck.is_public, deck.share_slug = True, f"slug-{n:02d}"
        deck.save()
        codes.append(me.post(report_url(deck.share_slug), {"reason": "spam"}).status_code)

    assert codes[:10] == [201] * 10 and 429 in codes[10:]


def test_reporting_does_not_hide_the_deck_by_itself(reported, anon):
    _, slug, _ = reported

    assert anon.get(f"/api/decks/shared/{slug}/").status_code == 200


# ---- only an admin may act ---------------------------------------------------------------------


def admin_routes(report):
    pk = report.pk
    return [
        ("get", QUEUE),
        ("get", f"{QUEUE}{pk}/"),
        ("post", f"{QUEUE}{pk}/dismiss/"),
        ("post", f"{QUEUE}{pk}/unpublish/"),
        ("post", f"{QUEUE}{pk}/restore/"),
    ]


def test_every_admin_route_rejects_visitors_and_ordinary_users(reported, user, other):
    deck, slug, report = reported
    for who in (client_for(), client_for(user), client_for(other)):  # the owner and reporter too
        for method, url in admin_routes(report):
            res = getattr(who, method)(url, {"note": "x"} if method == "post" else None)
            assert res.status_code in (401, 403), (method, url, res.status_code)
            assert res.status_code == (401 if who.handler._force_user is None else 403)

    deck.refresh_from_db()
    report.refresh_from_db()
    assert deck.is_public and not deck.sharing_locked and report.status == Status.OPEN
    assert len(mail.outbox) == 0


def test_a_staff_flag_is_the_only_thing_that_makes_an_admin(reported, other):
    _, _, report = reported
    other.is_staff = False
    other.save()

    assert client_for(other).get(QUEUE).status_code == 403
    assert client_for(other).post(f"{QUEUE}{report.pk}/dismiss/", {}).status_code == 403


def test_an_inactive_admin_is_refused(reported, admin):
    admin.is_active = False
    admin.save()

    assert client_for(admin).get(QUEUE).status_code in (401, 403)


# ---- the queue ---------------------------------------------------------------------------------


def test_the_queue_lists_open_reports_oldest_first(reported, admin, user, other):
    deck2 = make_deck(user, "Second")
    slug2 = share(client_for(user), deck2)
    client_for(other).post(report_url(slug2), {"reason": "wrong"})

    res = client_for(admin).get(QUEUE)

    body = res.json()
    assert res.status_code == 200 and body["total"] == 2
    first = body["reports"][0]
    assert first["deck"]["title"] == "Spanish" and first["reason"] == "spam"
    assert first["reason_label"] == "Spam or advertising"
    assert first["reporter"] == "other@example.com" and first["deck"]["card_count"] == 2
    assert [r["deck"]["title"] for r in body["reports"]] == ["Spanish", "Second"]


def test_resolved_reports_are_in_their_own_view(reported, admin):
    _, _, report = reported
    admin_client = client_for(admin)
    admin_client.post(f"{QUEUE}{report.pk}/dismiss/", {})

    assert admin_client.get(QUEUE).json()["total"] == 0
    resolved = admin_client.get(QUEUE, {"status": "resolved"}).json()
    assert resolved["total"] == 1 and resolved["reports"][0]["status"] == "dismissed"
    assert admin_client.get(QUEUE, {"status": "all"}).json()["total"] == 1
    assert admin_client.get(QUEUE, {"status": "bogus"}).status_code == 400


def test_the_detail_shows_cards_and_other_reports(reported, admin, user):
    deck, slug, report = reported
    third = user.__class__.objects.create_user("third@example.com", "correct-horse-battery-staple")
    client_for(third).post(report_url(slug), {"reason": "other"})

    body = client_for(admin).get(f"{QUEUE}{report.pk}/").json()

    assert body["cards"] == [
        {"front": "hello", "back": "hola", "hint": ""},
        {"front": "water", "back": "agua", "hint": ""},
    ]
    assert body["other_open_reports"] == 1


def test_an_unknown_report_is_404(admin):
    assert client_for(admin).get(f"{QUEUE}999/").status_code == 404


# ---- decisions ---------------------------------------------------------------------------------


def test_dismissing_keeps_the_deck_public_and_tells_nobody(reported, admin, anon):
    deck, slug, report = reported

    res = client_for(admin).post(f"{QUEUE}{report.pk}/dismiss/", {"note": "Looks fine"})

    assert res.status_code == 200 and res.json()["status"] == "dismissed"
    report.refresh_from_db()
    assert (
        report.resolved_by == admin
        and report.resolved_at
        and report.resolution_note == "Looks fine"
    )
    assert anon.get(f"/api/decks/shared/{slug}/").status_code == 200
    assert Notice.objects.count() == 0 and len(mail.outbox) == 0


def test_unpublishing_makes_the_public_page_404_and_locks_sharing(reported, admin, anon, client):
    deck, slug, report = reported

    res = client_for(admin).post(f"{QUEUE}{report.pk}/unpublish/", {"note": "This is spam."})

    assert res.status_code == 200 and res.json()["status"] == "actioned"
    assert anon.get(f"/api/decks/shared/{slug}/").status_code == 404
    deck.refresh_from_db()
    assert (deck.is_public, deck.share_slug, deck.sharing_locked) == (False, None, True)
    assert deck.sharing_note == "This is spam."
    # The owner cannot simply turn it back on, and sees why.
    assert client.post(f"/api/decks/{deck.pk}/share/").status_code == 403
    assert client.get(f"/api/decks/{deck.pk}/").json()["sharing_note"] == "This is spam."


def test_unpublishing_needs_a_note(reported, admin):
    _, _, report = reported

    for body in ({}, {"note": ""}, {"note": "   "}):
        res = client_for(admin).post(f"{QUEUE}{report.pk}/unpublish/", body)
        assert res.status_code == 400 and "note" in res.json()["error"]["fields"]
    assert Deck.objects.get().is_public is True


def test_the_owner_is_told_in_the_app_and_by_email(
    reported, admin, client, user, django_capture_on_commit_callbacks
):
    _, _, report = reported

    with django_capture_on_commit_callbacks(execute=True):
        client_for(admin).post(f"{QUEUE}{report.pk}/unpublish/", {"note": "This is spam."})

    notices = client.get("/api/notices/").json()
    assert len(notices) == 1 and "This is spam." in notices[0]["message"]
    assert notices[0]["kind"] == "deck_unpublished"
    assert [m.to for m in mail.outbox] == [[user.email]]
    assert "This is spam." in mail.outbox[0].body


def test_a_failing_email_does_not_undo_the_decision(
    reported, admin, monkeypatch, django_capture_on_commit_callbacks
):
    from apps.sharing import notify

    def boom(*a, **k):
        raise OSError("smtp down")

    monkeypatch.setattr(notify, "send_mail", boom)
    _, _, report = reported

    with django_capture_on_commit_callbacks(execute=True):
        res = client_for(admin).post(f"{QUEUE}{report.pk}/unpublish/", {"note": "Spam"})

    assert res.status_code == 200 and Notice.objects.count() == 1
    assert Deck.objects.get().sharing_locked is True


def test_unpublishing_settles_every_open_report_about_the_deck(reported, admin, user):
    deck, slug, first = reported
    third = user.__class__.objects.create_user("third@example.com", "correct-horse-battery-staple")
    client_for(third).post(report_url(slug), {"reason": "other"})

    client_for(admin).post(f"{QUEUE}{first.pk}/unpublish/", {"note": "Spam"})

    assert set(Report.objects.values_list("status", flat=True)) == {"actioned"}
    assert client_for(admin).get(QUEUE).json()["total"] == 0


def test_a_report_can_only_be_decided_once(reported, admin):
    _, _, report = reported
    admin_client = client_for(admin)
    admin_client.post(f"{QUEUE}{report.pk}/dismiss/", {})

    for action in ("dismiss", "unpublish"):
        res = admin_client.post(f"{QUEUE}{report.pk}/{action}/", {"note": "again"})
        assert res.status_code == 409 and res.json()["error"]["code"] == "already_resolved"
    assert Deck.objects.get().is_public is True


def test_restoring_lets_the_owner_share_again_but_does_not_republish(
    reported, admin, client, anon, django_capture_on_commit_callbacks
):
    deck, slug, report = reported
    admin_client = client_for(admin)
    admin_client.post(f"{QUEUE}{report.pk}/unpublish/", {"note": "Spam"})

    with django_capture_on_commit_callbacks(execute=True):
        res = admin_client.post(f"{QUEUE}{report.pk}/restore/")

    assert res.status_code == 200
    deck.refresh_from_db()
    assert (deck.sharing_locked, deck.is_public, deck.share_slug, deck.sharing_note) == (
        False,
        False,
        None,
        "",
    )
    assert anon.get(f"/api/decks/shared/{slug}/").status_code == 404
    new_slug = share(client, deck)
    assert new_slug != slug and anon.get(f"/api/decks/shared/{new_slug}/").status_code == 200


def test_restoring_an_unlocked_deck_is_refused(reported, admin):
    _, _, report = reported

    assert client_for(admin).post(f"{QUEUE}{report.pk}/restore/").status_code == 400


# ---- notices -----------------------------------------------------------------------------------


def test_notices_are_private_and_can_be_dismissed(user, other, client):
    mine = Notice.objects.create(user=user, kind="x", message="for me")
    theirs = Notice.objects.create(user=other, kind="x", message="for them")

    assert [n["message"] for n in client.get("/api/notices/").json()] == ["for me"]
    assert client.post(f"/api/notices/{theirs.pk}/dismiss/").status_code == 404
    assert client.post(f"/api/notices/{mine.pk}/dismiss/").status_code == 204
    assert client.get("/api/notices/").json() == []
    assert client_for().get("/api/notices/").status_code == 401


def test_deleting_the_deck_removes_its_reports(reported, client):
    deck, _, _ = reported

    client.delete(f"/api/decks/{deck.pk}/")

    assert Report.objects.count() == 0
