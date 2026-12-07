"""Every API route must require a login unless it is listed here on purpose."""

import re

import pytest
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.test import APIClient

PUBLIC = {
    "api/health/",
    "api/auth/register/",
    "api/auth/login/",
    "api/auth/refresh/",
    "api/auth/logout/",
    "api/decks/shared/<str:slug>/",  # the public page: an unguessable link is the credential
    "api/reminders/unsubscribe/",  # the signed link in a reminder email is the credential
}


def routes(patterns=None, prefix=""):
    for entry in get_resolver().url_patterns if patterns is None else patterns:
        route = prefix + str(entry.pattern)
        if isinstance(entry, URLResolver):
            yield from routes(entry.url_patterns, route)
        elif isinstance(entry, URLPattern):
            yield route


API_ROUTES = sorted(r for r in routes() if r.startswith("api/"))


def test_the_public_list_has_no_stale_entries():
    assert PUBLIC <= set(API_ROUTES)


@pytest.mark.django_db
@pytest.mark.parametrize("route", [r for r in API_ROUTES if r not in PUBLIC])
def test_route_rejects_anonymous_requests(route):
    path = "/" + re.sub(r"<[^>]+>", "1", route)  # any id will do: the login check comes first

    for method in ("get", "post", "put", "patch", "delete"):
        res = getattr(APIClient(), method)(path)
        assert res.status_code == 401, f"{method.upper()} {path}"
