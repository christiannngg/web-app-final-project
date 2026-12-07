"""Sprint 6 audit: hostile input must be stored or refused as plain text, never run.

SQL payloads go to every place a string reaches a query (search, filters, sort, login, ids);
script payloads go to every text field and must come back as inert JSON text.
CSV-injection payloads have their own tests in apps/portability/tests/test_malicious.py.
"""

import json

import pytest
from django.db import connection
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks.models import Card, Deck
from conftest import BROWSER_HEADERS, PASSWORD

pytestmark = pytest.mark.django_db

SQL = [
    "' OR '1'='1",
    "'; DROP TABLE decks_deck; --",
    '" OR 1=1 --',
    "1; SELECT pg_sleep(5)--",
    "' UNION SELECT email, password, 1 FROM accounts_user --",
    "%' OR title LIKE '%",
    "\\'; DELETE FROM decks_card; --",
    "admin'--",
    "1 OR 1=1",
    "%00",
]
XSS = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    '"><svg/onload=alert(1)>',
    "javascript:alert(1)",
    "<iframe src=javascript:alert(1)>",
    "</script><script>alert(document.cookie)</script>",
    "{{7*7}}${7*7}<%= 7*7 %>",
    '<a href="javascript:alert(1)">x</a>',
]
SECRET_TITLE = "VICTIMS-PRIVATE-DECK"


@pytest.fixture
def victim(db):
    user = User.objects.create_user("victim@example.com", PASSWORD)
    deck = Deck.objects.create(owner=user, title=SECRET_TITLE)
    Card.objects.create(deck=deck, front=SECRET_TITLE, back="x", position=1)
    return user


@pytest.fixture
def attacker(db):
    return User.objects.create_user("attacker@example.com", PASSWORD)


def as_user(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def text(res):
    return b"".join(res.streaming_content).decode() if res.streaming else res.content.decode()


@pytest.mark.parametrize("payload", SQL)
def test_sql_payloads_in_search_and_filters_find_nothing_and_break_nothing(
    payload, victim, attacker
):
    client = as_user(attacker)
    own = Deck.objects.create(owner=attacker, title="mine")
    Card.objects.create(deck=own, front="plain", back="plain", position=1)

    for path in (
        "/api/search/cards/",
        "/api/search/decks/",
    ):
        for params in ({"q": payload}, {"tag": payload}, {"folder": payload}, {"due": payload}):
            res = client.get(path, params)
            assert res.status_code in (200, 400), f"{path} {params} -> {res.status_code}"
            assert SECRET_TITLE not in text(res)

    for path in ("/api/study/due/", "/api/study/stats/", "/api/export/decks/"):
        for params in ({"deck": payload}, {"days": payload}, {"limit": payload}, {"ids": payload}):
            res = client.get(path, params)
            assert res.status_code in (200, 400), f"{path} {params} -> {res.status_code}"
            assert SECRET_TITLE not in text(res)

    # the tables and the victim's rows are all still there
    assert Deck.objects.filter(title=SECRET_TITLE).count() == 1
    assert Card.objects.filter(front=SECRET_TITLE).count() == 1
    assert User.objects.count() == 2


@pytest.mark.parametrize("payload", SQL)
def test_sql_payloads_as_identifiers_and_slugs_are_just_not_found(payload, victim, attacker):
    client = as_user(attacker)
    for path in (
        f"/api/decks/{payload}/",
        f"/api/folders/{payload}/",
        f"/api/decks/shared/{payload}/",
    ):
        res = client.get(path)
        assert res.status_code == 404, path
        assert SECRET_TITLE not in text(res)
    assert Deck.objects.filter(title=SECRET_TITLE).exists()


@pytest.mark.parametrize("payload", SQL)
def test_sql_payloads_in_login_fields_never_log_anyone_in(payload, victim):
    client = APIClient(headers=BROWSER_HEADERS)
    res = client.post("/api/auth/login/", {"email": payload, "password": payload}, format="json")
    assert res.status_code in (400, 401)
    res = client.post(
        "/api/auth/login/",
        {"email": f"victim@example.com{payload}", "password": payload},
        format="json",
    )
    assert res.status_code in (400, 401)
    assert "access" not in res.json()


@pytest.mark.parametrize("payload", SQL)
def test_sql_payloads_saved_as_text_come_back_unchanged(payload, attacker):
    client = as_user(attacker)
    res = client.post(
        "/api/decks/", {"title": payload[:100], "description": payload}, format="json"
    )
    assert res.status_code in (201, 400)
    if res.status_code == 201:
        deck_id = res.json()["id"]
        again = client.get(f"/api/decks/{deck_id}/").json()
        assert again["description"] == Deck.objects.get(pk=deck_id).description  # stored as text
    assert Deck.objects.model._meta.db_table in connection.introspection.table_names()


@pytest.mark.parametrize("payload", XSS)
def test_script_payloads_are_stored_as_text_and_returned_as_json_only(payload, attacker):
    client = as_user(attacker)

    deck = client.post(
        "/api/decks/", {"title": payload[:100], "description": payload}, format="json"
    )
    assert deck.status_code in (201, 400), deck.content
    deck = Deck.objects.create(owner=attacker, title="holder")
    card = client.post(
        f"/api/decks/{deck.pk}/cards/",
        {"front": payload, "back": payload, "hint": payload},
        format="json",
    )
    assert card.status_code in (201, 400), card.content

    for path in (f"/api/decks/{deck.pk}/cards/", "/api/decks/", "/api/search/cards/?q=alert"):
        res = client.get(path)
        assert res["Content-Type"].startswith("application/json"), path
        assert res["X-Content-Type-Options"] == "nosniff"
        json.loads(text(res))  # valid JSON: nothing is wrapped in HTML

    # shared pages carry the same text, so check the public page too
    client.post(f"/api/decks/{deck.pk}/share/")
    slug = Deck.objects.get(pk=deck.pk).share_slug
    res = APIClient().get(f"/api/decks/shared/{slug}/")
    assert res.status_code == 200
    assert res["Content-Type"].startswith("application/json")
    assert res["X-Content-Type-Options"] == "nosniff"


def test_html_is_not_rendered_by_any_error_page(attacker):
    client = as_user(attacker)
    for path in ("/api/<script>alert(1)</script>/", "/nope/<img src=x onerror=alert(1)>"):
        res = client.get(path)
        assert res.status_code == 404
        assert "<script>" not in res.content.decode()
        assert "onerror" not in res.content.decode()


def test_oversized_and_wrong_typed_bodies_are_refused_not_crashing(attacker):
    client = as_user(attacker)
    for body in (
        {"title": "x" * 100_000},
        {"title": ["a"], "description": {"b": 1}},
        {"title": None},
        [],
    ):
        res = client.post("/api/decks/", body, format="json")
        assert res.status_code == 400, body
    res = client.post("/api/decks/", "{not json", content_type="application/json")
    assert res.status_code == 400


@pytest.mark.parametrize(
    "content_type",
    ["application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "text/plain"],
)
def test_forms_and_other_body_types_are_refused_outside_the_upload_endpoints(
    content_type, attacker
):
    """A cross-site HTML form can only send these types, so the API simply does not read them."""
    client = as_user(attacker)
    for path in ("/api/decks/", "/api/folders/", "/api/ai/cards/"):
        res = client.post(path, "title=x&name=x", content_type=content_type)
        assert res.status_code == 415, f"{path} {content_type}"
    assert not Deck.objects.filter(owner=attacker).exists()
