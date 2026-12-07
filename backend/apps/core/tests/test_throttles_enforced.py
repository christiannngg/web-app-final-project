"""Sprint 6 audit: every configured rate limit actually stops the (limit + 1)th request."""

import pytest
from django.conf import settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.decks.models import Deck
from conftest import BROWSER_HEADERS, PASSWORD

pytestmark = pytest.mark.django_db

RATES = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]

# scope -> (needs login, method, path, body). Any request that reaches the view counts, even a
# refused one, so the cheapest failing request is used.
CASES = {
    "login": (False, "post", "/api/auth/login/", {"email": "a@example.com", "password": "x"}),
    "login_ip": (False, "post", "/api/auth/login/", None),  # a different email each time
    "register": (False, "post", "/api/auth/register/", {"email": "bad", "password": "x"}),
    "session": (False, "post", "/api/auth/refresh/", None),
    "password": (True, "post", "/api/me/password/", {}),
    "review": (True, "post", "/api/study/review/", {}),
    "csv_import": (True, "post", "/api/import/decks/preview/", {}),
    "csv_export": (True, "get", "/api/export/decks/", None),
    "unsubscribe": (False, "post", "/api/reminders/unsubscribe/", {"token": "nope"}),
    "public_deck": (False, "get", "/api/decks/shared/nothing-here/", None),
    "share": (True, "post", "/api/decks/{deck}/share/", None),
    "clone": (True, "post", "/api/decks/shared/nothing-here/clone/", None),
    "report": (True, "post", "/api/decks/shared/nothing-here/report/", {}),
    "ai": (True, "post", "/api/ai/cards/", {}),
}


def limit(scope):
    return int(RATES[scope].split("/")[0])


def test_every_configured_scope_has_a_case_here():
    assert set(RATES) == set(CASES)


@pytest.mark.parametrize("scope", sorted(CASES))
def test_the_request_after_the_limit_is_refused_with_429(scope):
    needs_login, method, path, body = CASES[scope]
    user = User.objects.create_user("limited@example.com", PASSWORD)
    deck = Deck.objects.create(owner=user, title="d")
    path = path.format(deck=deck.pk)
    client = APIClient(headers=BROWSER_HEADERS)
    if needs_login:
        client.force_authenticate(user)

    for n in range(limit(scope)):
        extra = {"email": f"user{n}@example.com", "password": "x"} if scope == "login_ip" else body
        res = getattr(client, method)(path, extra, format="json")
        assert res.status_code != 429, f"{scope}: refused request {n + 1} of {limit(scope)}"

    extra = {"email": "one-more@example.com", "password": "x"} if scope == "login_ip" else body
    res = getattr(client, method)(path, extra, format="json")
    assert res.status_code == 429, f"{scope}: request {limit(scope) + 1} got {res.status_code}"
    assert res.json()["error"]["code"] in {"throttled", "rate_limited", "too_many_requests"}, (
        res.json()
    )
    assert "Retry-After" in res.headers or "retry_after" in str(res.json())
