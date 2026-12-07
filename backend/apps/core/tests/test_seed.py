import io

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from apps.accounts.models import User
from apps.decks import serializers as ser
from apps.decks.models import (
    DESCRIPTION_MAX_LENGTH,
    SIDE_MAX_LENGTH,
    TITLE_MAX_LENGTH,
    Card,
    Deck,
    Folder,
    Tag,
)
from conftest import PASSWORD

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _env(monkeypatch, settings):
    settings.DEBUG = True
    monkeypatch.setenv("SEED_DEMO_PASSWORD", PASSWORD)
    monkeypatch.delenv("SEED_DEMO_EMAIL", raising=False)


def seed(*args):
    out = io.StringIO()
    call_command("seed", *args, stdout=out)
    return out.getvalue()


def test_it_creates_the_demo_user_with_decks_cards_folders_and_tags():
    seed()

    user = User.objects.get(email="demo@example.com")
    assert user.check_password(PASSWORD)
    assert not user.is_staff and not user.is_superuser
    assert user.decks.count() == 3
    assert Card.objects.filter(deck__owner=user).count() == 40
    assert sorted(user.folders.values_list("name", flat=True)) == ["Geography", "Languages"]
    assert sorted(user.tags.values_list("name", flat=True)) == [
        "beginner",
        "geography",
        "programming",
        "vocabulary",
    ]
    by_title = {d.title: d for d in user.decks.all()}
    assert by_title["Spanish basics"].folder.name == "Languages"
    assert by_title["Python basics"].folder is None
    assert by_title["Python basics"].tags.count() == 2


def test_running_it_again_adds_nothing_and_keeps_edits():
    seed()
    deck = Deck.objects.get(title="Spanish basics")
    deck.description = "My own words"
    deck.save()
    Card.objects.filter(deck=deck).first().delete()

    output = seed()

    assert "0 decks, 0 cards, 0 folders added" in output
    assert (Deck.objects.count(), Card.objects.count(), Tag.objects.count()) == (3, 39, 4)
    assert Deck.objects.get(title="Spanish basics").description == "My own words"
    assert User.objects.count() == 1


def test_reset_rebuilds_the_demo_content_only():
    seed()
    other = User.objects.create_user("someone@example.com", PASSWORD)
    keep = Deck.objects.create(owner=other, title="Spanish basics")
    keep.tags.add(Tag.objects.create(owner=other, name="beginner"))
    Deck.objects.filter(owner__email="demo@example.com", title="Spanish basics").update(
        description="changed"
    )

    seed("--reset")

    demo = User.objects.get(email="demo@example.com")
    assert demo.decks.count() == 3 and Card.objects.filter(deck__owner=demo).count() == 40
    assert demo.decks.get(title="Spanish basics").description != "changed"
    assert other.decks.count() == 1 and other.tags.count() == 1


def test_the_password_comes_from_the_environment(monkeypatch):
    monkeypatch.delenv("SEED_DEMO_PASSWORD")

    with pytest.raises(CommandError, match="SEED_DEMO_PASSWORD"):
        seed()

    assert not User.objects.exists()


def test_a_weak_password_is_refused(monkeypatch):
    monkeypatch.setenv("SEED_DEMO_PASSWORD", "password")

    with pytest.raises(CommandError, match="too weak"):
        seed()

    assert not User.objects.exists()


def test_it_will_not_run_with_debug_off_unless_told_to(settings):
    settings.DEBUG = False

    with pytest.raises(CommandError, match="DJANGO_DEBUG"):
        seed()
    assert not User.objects.exists()

    seed("--allow-production")
    assert User.objects.filter(email="demo@example.com").exists()


def test_it_will_not_touch_an_admin_account(monkeypatch):
    User.objects.create_superuser("demo@example.com", PASSWORD)

    with pytest.raises(CommandError, match="admin"):
        seed()

    assert not Deck.objects.exists()


def test_the_email_can_be_changed(monkeypatch):
    monkeypatch.setenv("SEED_DEMO_EMAIL", " Showcase@Example.com ")

    seed()

    assert User.objects.get().email == "showcase@example.com"


def test_the_demo_content_obeys_the_same_limits_as_the_app():
    from apps.decks import seed_data

    assert len(seed_data.DECKS) == 3 and sum(len(d["cards"]) for d in seed_data.DECKS) == 40
    for spec in seed_data.DECKS:
        assert len(spec["title"]) <= TITLE_MAX_LENGTH
        assert len(spec["description"]) <= DESCRIPTION_MAX_LENGTH
        assert len(spec["tags"]) <= ser.MAX_TAGS_PER_DECK
        assert spec["folder"] in [None, *seed_data.FOLDERS]
        assert len(spec["cards"]) <= ser.MAX_CARDS_PER_DECK
        for front, back, hint in spec["cards"]:
            assert front.strip() and back.strip()
            assert len(front) <= SIDE_MAX_LENGTH and len(back) <= SIDE_MAX_LENGTH
            assert len(hint) <= 200 and "\n" not in hint
    assert all(len(f) <= 50 for f in seed_data.FOLDERS)
    assert all(len(t) <= 30 for d in seed_data.DECKS for t in d["tags"])
    assert Folder.objects.count() == 0  # the data alone creates nothing


def test_the_demo_user_can_log_in_and_sees_only_its_own_decks(client):
    seed()
    User.objects.create_user("other@example.com", PASSWORD)

    from rest_framework.test import APIClient

    api = APIClient()
    api.force_authenticate(User.objects.get(email="demo@example.com"))
    assert len(api.get("/api/decks/").json()) == 3
    other = APIClient()
    other.force_authenticate(User.objects.get(email="other@example.com"))
    assert other.get("/api/decks/").json() == []


def test_share_publishes_the_first_deck_once_and_the_public_page_works():
    out = io.StringIO()
    call_command("seed", "--share", stdout=out)
    deck = Deck.objects.filter(is_public=True).get()
    slug = deck.share_slug
    assert f"/s/{slug}" in out.getvalue()

    call_command("seed", "--share", stdout=io.StringIO())  # again: the same link, nothing new
    assert Deck.objects.filter(is_public=True).count() == 1
    assert Deck.objects.get(pk=deck.pk).share_slug == slug

    from rest_framework.test import APIClient

    page = APIClient().get(f"/api/decks/shared/{slug}/")  # no login
    assert page.status_code == 200 and page.json()["card_count"] > 0
    assert "demo@example.com" not in page.content.decode()


def test_without_share_nothing_is_published():
    call_command("seed", stdout=io.StringIO())
    assert not Deck.objects.filter(is_public=True).exists()
