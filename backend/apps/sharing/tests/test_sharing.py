import json

import pytest

from apps.decks.models import Deck
from apps.sharing.serializers import PublicCardSerializer

from .conftest import client_for, make_deck, share

pytestmark = pytest.mark.django_db


def public(slug):
    return f"/api/decks/shared/{slug}/"


# ---- the owner turns sharing on and off -----------------------------------------------------


def test_sharing_gives_an_unguessable_link(client, user):
    deck = make_deck(user)

    res = client.post(f"/api/decks/{deck.pk}/share/")

    body = res.json()
    assert res.status_code == 200 and body["is_public"] is True
    assert len(body["share_slug"]) >= 16
    assert make_deck(user, "Other").share_slug is None


def test_two_decks_never_share_a_link(client, user):
    a, b = make_deck(user, "A"), make_deck(user, "B")

    assert share(client, a) != share(client, b)


def test_sharing_twice_keeps_the_same_link(client, shared):
    deck, slug = shared

    assert client.post(f"/api/decks/{deck.pk}/share/").json()["share_slug"] == slug


def test_an_empty_deck_cannot_be_shared(client, user):
    deck = make_deck(user, cards=())

    res = client.post(f"/api/decks/{deck.pk}/share/")

    assert res.status_code == 400
    assert "Add at least one card" in json.dumps(res.json())


def test_revoking_kills_the_link_and_a_new_share_makes_a_new_one(client, anon, shared):
    deck, slug = shared

    res = client.delete(f"/api/decks/{deck.pk}/share/")

    assert res.json()["is_public"] is False and res.json()["share_slug"] is None
    assert anon.get(public(slug)).status_code == 404
    assert share(client, deck) != slug
    assert anon.get(public(slug)).status_code == 404


def test_revoking_a_private_deck_is_harmless(client, user):
    deck = make_deck(user)

    assert client.delete(f"/api/decks/{deck.pk}/share/").status_code == 200


def test_only_the_owner_can_change_sharing(user, other):
    deck = make_deck(user)

    for method in ("post", "delete"):
        assert getattr(client_for(other), method)(f"/api/decks/{deck.pk}/share/").status_code == 404
        assert getattr(client_for(), method)(f"/api/decks/{deck.pk}/share/").status_code == 401
    assert Deck.objects.get().is_public is False


def test_editing_a_deck_cannot_make_it_public_or_pick_a_link(client, user):
    deck = make_deck(user)

    client.patch(
        f"/api/decks/{deck.pk}/",
        {"is_public": True, "share_slug": "chosen", "sharing_locked": False, "attribution": "x"},
        format="json",
    )

    deck.refresh_from_db()
    assert (deck.is_public, deck.share_slug, deck.attribution) == (False, None, "")


# ---- visitors --------------------------------------------------------------------------------


def test_a_visitor_reads_a_public_deck_without_logging_in(anon, shared):
    _, slug = shared

    res = anon.get(public(slug))

    assert res.status_code == 200
    body = res.json()
    assert body["title"] == "Spanish" and body["card_count"] == 2
    assert body["cards"] == [
        {"front": "hello", "back": "hola", "hint": ""},
        {"front": "water", "back": "agua", "hint": ""},
    ]
    assert body["viewer"] == {"signed_in": False, "is_owner": False, "clone_id": None}
    assert res["Cache-Control"] == "no-store"


def test_nothing_private_leaks_from_the_public_page(anon, user, client):
    from apps.accounts.models import profile_for
    from apps.decks.models import Folder, Tag

    folder = Folder.objects.create(owner=user, name="Secret folder")
    deck = make_deck(user, "Public", folder=folder)
    deck.tags.add(Tag.objects.create(owner=user, name="visible-tag"))
    profile = profile_for(user)
    profile.display_name = "Ana"
    profile.save()
    slug = share(client, deck)

    res = anon.get(public(slug))
    text = res.content.decode()
    body = res.json()

    # The exact set of fields is the allowlist: adding a field to a model never exposes it.
    assert set(body) == {
        "title",
        "description",
        "tags",
        "author",
        "card_count",
        "cards",
        "updated_at",
        "viewer",
    }
    assert set(body["cards"][0]) == {"front", "back", "hint"}
    assert set(PublicCardSerializer.Meta.fields) == {"front", "back", "hint"}
    assert body["author"] == "Ana" and body["tags"] == ["visible-tag"]
    for secret in (user.email, "Secret folder", slug, "password", "folder"):
        assert secret not in text, secret


def test_an_owner_without_a_display_name_is_a_learner(anon, shared):
    _, slug = shared

    assert anon.get(public(slug)).json()["author"] == "A learner"


@pytest.mark.parametrize("slug", ["nope", "0", "a" * 40, "../etc", "%00"])
def test_unknown_links_are_404(anon, slug):
    assert anon.get(public(slug)).status_code == 404


def test_a_private_deck_is_not_reachable_by_id_or_anything_else(anon, user):
    deck = make_deck(user)

    assert anon.get(public(str(deck.pk))).status_code == 404
    assert anon.get(f"/api/decks/{deck.pk}/").status_code == 401


def test_a_public_page_is_read_only(anon, shared):
    _, slug = shared

    for method in ("post", "put", "patch", "delete"):
        assert getattr(anon, method)(public(slug)).status_code in (404, 405, 401)


def test_the_viewer_flags_for_signed_in_people(shared, other, client):
    deck, slug = shared

    assert client.get(public(slug)).json()["viewer"]["is_owner"] is True
    seen = client_for(other).get(public(slug)).json()["viewer"]
    assert seen == {"signed_in": True, "is_owner": False, "clone_id": None}


def test_the_public_page_is_rate_limited(anon, shared):
    _, slug = shared

    codes = [anon.get(public(slug)).status_code for _ in range(125)]

    assert codes[:120] == [200] * 120 and 429 in codes[120:]


def test_the_public_page_does_not_run_a_query_per_card(anon, client, user):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    def queries(cards):
        slug = share(
            client, make_deck(user, f"D{cards}", cards=[(f"q{n}", "a") for n in range(cards)])
        )
        with CaptureQueriesContext(connection) as ctx:
            assert anon.get(public(slug)).status_code == 200
        return len(ctx)

    queries(3)  # warms up the rate-limit cache and the owner's profile
    assert queries(4) == queries(60)


def test_html_in_a_card_is_returned_as_json_text(anon, user, client):
    deck = make_deck(user, cards=[("<script>alert(1)</script>", "<img src=x onerror=alert(2)>")])
    slug = share(client, deck)

    res = anon.get(public(slug))

    assert res["Content-Type"].startswith("application/json")
    assert res.json()["cards"][0]["front"] == "<script>alert(1)</script>"


def test_deleting_the_deck_removes_the_link(anon, client, shared):
    deck, slug = shared

    client.delete(f"/api/decks/{deck.pk}/")

    assert anon.get(public(slug)).status_code == 404
