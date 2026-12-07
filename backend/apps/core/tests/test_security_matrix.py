"""Sprint 6 security audit: the rules that must hold for every route, in one place.

* anonymous  -> 401 (see test_route_security.py, which walks every route)
* wrong user -> 404 or 403, and none of the owner's data in the answer
* non-admin  -> 403 on every moderation route
* passwords  -> Argon2 in the database
* throttles  -> every limit that is configured is used, and every limit that is used is configured
"""

import json
import re
import uuid

import pytest
from django.conf import settings
from django.db import connection
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.core.tests.test_route_security import API_ROUTES
from apps.decks.models import Card, Deck, Folder
from apps.sharing.models import Notice, Report, Status
from apps.study.models import CardState
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

SECRET = "ONLY-ALICE-SHOULD-SEE-THIS"


def body(res):
    if getattr(res, "streaming", False):
        return b"".join(res.streaming_content).decode()
    return res.content.decode()


def client_for(user=None):
    client = APIClient()
    if user is not None:
        client.force_authenticate(user)
    return client


@pytest.fixture
def alice(db):
    return User.objects.create_user("alice@example.com", PASSWORD)


@pytest.fixture
def mallory(db):
    return User.objects.create_user("mallory@example.com", PASSWORD)


@pytest.fixture
def admin(db):
    return User.objects.create_user("root@example.com", PASSWORD, is_staff=True)


@pytest.fixture
def world(alice):
    """Everything alice owns, with her secret in every text field."""
    folder = Folder.objects.create(owner=alice, name=SECRET)
    deck = Deck.objects.create(owner=alice, title=SECRET, description=SECRET, folder=folder)
    card = Card.objects.create(deck=deck, front=SECRET, back=SECRET, position=1)
    notice = Notice.objects.create(user=alice, kind="x", message=SECRET)
    return {"folder": folder, "deck": deck, "card": card, "notice": notice}


def paths(w):
    d, c, f, n = w["deck"].pk, w["card"].pk, w["folder"].pk, w["notice"].pk
    review = {"card": c, "quality": 4, "client_id": str(uuid.uuid4())}
    return [
        ("get", f"/api/decks/{d}/", None),
        ("patch", f"/api/decks/{d}/", {"title": "mine now"}),
        ("put", f"/api/decks/{d}/", {"title": "mine now"}),
        ("delete", f"/api/decks/{d}/", None),
        ("post", f"/api/decks/{d}/share/", None),
        ("delete", f"/api/decks/{d}/share/", None),
        ("get", f"/api/decks/{d}/cards/", None),
        ("post", f"/api/decks/{d}/cards/", {"front": "a", "back": "b"}),
        ("post", f"/api/decks/{d}/cards/bulk/", {"cards": [{"front": "a", "back": "b"}]}),
        ("put", f"/api/decks/{d}/cards/order/", {"ids": [c]}),
        ("get", f"/api/decks/{d}/cards/{c}/", None),
        ("patch", f"/api/decks/{d}/cards/{c}/", {"front": "changed"}),
        ("delete", f"/api/decks/{d}/cards/{c}/", None),
        ("get", f"/api/folders/{f}/", None),
        ("patch", f"/api/folders/{f}/", {"name": "mine now"}),
        ("delete", f"/api/folders/{f}/", None),
        ("post", "/api/study/review/", review),
        ("post", f"/api/notices/{n}/dismiss/", None),
    ]


def test_another_users_objects_are_not_found_or_forbidden_and_never_changed(mallory, world):
    client = client_for(mallory)
    for method, path, data in paths(world):
        res = getattr(client, method)(path, data, format="json")
        assert res.status_code in (403, 404, 405), f"{method.upper()} {path} -> {res.status_code}"
        assert SECRET not in body(res), f"{method.upper()} {path} leaked data"

    deck = Deck.objects.get(pk=world["deck"].pk)  # still there, still alice's, unchanged
    assert deck.owner.email == "alice@example.com" and deck.title == SECRET
    assert not deck.is_public and deck.share_slug is None
    assert Card.objects.get(pk=world["card"].pk).front == SECRET
    assert Folder.objects.get(pk=world["folder"].pk).name == SECRET
    assert Notice.objects.get(pk=world["notice"].pk).dismissed_at is None
    assert not CardState.objects.filter(card=world["card"]).exists()  # nobody else's review counted


def test_lists_search_and_exports_only_contain_the_callers_own_data(mallory, world):
    client = client_for(mallory)
    for path in (
        "/api/decks/",
        "/api/folders/",
        "/api/notices/",
        "/api/search/cards/?q=ONLY",
        "/api/search/decks/?q=ONLY",
        "/api/study/due/",
        "/api/study/summary/",
        "/api/study/stats/",
        "/api/export/decks/",
        "/api/me/",
    ):
        res = client.get(path)
        assert res.status_code == 200, path
        assert SECRET not in body(res), f"{path} leaked data"


def test_wrong_user_cannot_use_someone_elses_folder_or_card_ids_in_their_own_requests(
    mallory, world
):
    client = client_for(mallory)
    mine = Deck.objects.create(owner=mallory, title="mine")

    res = client.patch(f"/api/decks/{mine.pk}/", {"folder": world["folder"].pk}, format="json")
    assert res.status_code == 400 and SECRET not in body(res)

    res = client.put(
        f"/api/decks/{mine.pk}/cards/order/", {"ids": [world["card"].pk]}, format="json"
    )
    assert res.status_code in (400, 404)
    assert Card.objects.get(pk=world["card"].pk).deck_id == world["deck"].pk


def test_mallory_cannot_report_or_clone_or_read_a_private_deck_by_id_as_a_slug(mallory, world):
    client = client_for(mallory)
    for path in (f"/api/decks/shared/{world['deck'].pk}/", f"/api/decks/shared/{SECRET}/"):
        assert client.get(path).status_code == 404
        assert client.post(path + "clone/").status_code == 404
        assert client.post(path + "report/", {"reason": "spam"}, format="json").status_code == 404


MODERATION = [r for r in API_ROUTES if r.startswith("api/moderation/")]


def test_there_are_moderation_routes_to_check():
    assert len(MODERATION) >= 5


@pytest.mark.parametrize("route", MODERATION)
def test_every_moderation_route_is_forbidden_for_a_non_admin(route, mallory, alice, world):
    deck = world["deck"]
    report = Report.objects.create(deck=deck, reporter=mallory, reason="spam")
    path = "/" + re.sub(r"<[^>]+>", str(report.pk), route)

    for who in (mallory, alice):  # a reporter and an owner are still not admins
        client = client_for(who)
        for method in ("get", "post", "put", "patch", "delete"):
            res = getattr(client, method)(path, {"note": "x"}, format="json")
            assert res.status_code == 403, f"{who.email} {method.upper()} {path}"
    report.refresh_from_db()
    assert report.status == Status.OPEN


def test_the_admin_flag_cannot_be_set_through_any_user_facing_route(client=None):
    client = APIClient()
    res = client.post(
        "/api/auth/register/",
        {
            "email": "sneaky@example.com",
            "password": PASSWORD,
            "is_staff": True,
            "is_superuser": True,
        },
        format="json",
        headers={"Origin": "http://localhost:5173", "X-Requested-With": "flashcards-web"},
    )
    assert res.status_code in (200, 201), res.content
    user = User.objects.get(email="sneaky@example.com")
    assert not user.is_staff and not user.is_superuser
    res = client_for(user).patch(
        "/api/me/", {"is_staff": True, "email": "x@example.com"}, format="json"
    )
    user.refresh_from_db()
    assert not user.is_staff and user.email == "sneaky@example.com"


def test_passwords_are_stored_as_argon2_hashes(alice):
    with connection.cursor() as cursor:
        cursor.execute("SELECT password FROM accounts_user WHERE email = %s", [alice.email])
        stored = cursor.fetchone()[0]
    assert stored.startswith("argon2$argon2id$"), stored[:20]
    assert PASSWORD not in stored
    assert settings.PASSWORD_HASHERS[0].endswith("Argon2PasswordHasher")


def test_registering_through_the_api_also_stores_argon2():
    res = APIClient().post(
        "/api/auth/register/",
        {"email": "new@example.com", "password": PASSWORD},
        format="json",
        headers={"Origin": "http://localhost:5173", "X-Requested-With": "flashcards-web"},
    )
    assert res.status_code in (200, 201), res.content
    assert User.objects.get(email="new@example.com").password.startswith("argon2$")
    assert PASSWORD not in res.content.decode()


def test_responses_carry_the_basic_security_headers(alice):
    res = client_for(alice).get("/api/me/")
    assert res["X-Content-Type-Options"] == "nosniff"
    assert res["X-Frame-Options"] == "DENY"
    assert res["Referrer-Policy"] == "same-origin"
    assert "password" not in res.content.decode().lower()


def test_cors_allows_only_the_frontend_origin(alice):
    ok = APIClient().get("/api/health/", headers={"Origin": "http://localhost:5173"})
    assert ok["Access-Control-Allow-Origin"] == "http://localhost:5173"
    bad = APIClient().get("/api/health/", headers={"Origin": "https://evil.example"})
    assert "Access-Control-Allow-Origin" not in bad
    assert settings.CORS_ALLOW_ALL_ORIGINS is False
    assert "*" not in settings.CORS_ALLOWED_ORIGINS


def test_every_configured_throttle_is_used_and_every_used_throttle_is_configured():
    used = set()
    for module in ("accounts", "ai", "portability", "sharing", "study", "core"):
        mod = __import__(f"apps.{module}.throttles", fromlist=["*"]) if _has(module) else None
        if mod:
            used |= {
                obj.scope
                for obj in vars(mod).values()
                if isinstance(obj, type) and getattr(obj, "scope", None)
            }
    configured = set(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"])
    assert used <= configured, f"throttle with no rate: {used - configured}"
    assert configured <= used, f"rate that nothing uses: {configured - used}"


def _has(module):
    try:
        __import__(f"apps.{module}.throttles")
    except ImportError:
        return False
    return True


# --- cookies and production settings ----------------------------------------------------------


def login_response(user, settings, secure):
    settings.REFRESH_COOKIE_SECURE = secure
    client = APIClient(
        headers={"Origin": "http://localhost:5173", "X-Requested-With": "flashcards-web"}
    )
    return client.post(
        "/api/auth/login/", {"email": user.email, "password": PASSWORD}, format="json"
    )


@pytest.mark.parametrize("secure", [True, False])
def test_the_refresh_cookie_is_httponly_strict_and_only_sent_to_the_auth_endpoints(
    alice, settings, secure
):
    res = login_response(alice, settings, secure)
    cookie = res.cookies[settings.REFRESH_COOKIE_NAME]

    assert cookie["httponly"] is True
    assert cookie["samesite"] == "Strict"
    assert cookie["path"] == "/api/auth/"
    assert bool(cookie["secure"]) is secure
    assert int(cookie["max-age"]) <= 7 * 24 * 3600
    assert "refresh" not in res.json()  # the token is never in the body, so scripts can't read it


def test_the_cookie_is_secure_whenever_debug_is_off():
    import os
    import subprocess
    import sys

    env = {
        **os.environ,
        "DJANGO_DEBUG": "false",
        "DJANGO_SECRET_KEY": "x" * 50,
        "DATABASE_URL": "postgres://u:p@localhost/db",
        "DJANGO_ALLOWED_HOSTS": "api.example.com",
        "CORS_ALLOWED_ORIGINS": "https://app.example.com",
        "CSRF_TRUSTED_ORIGINS": "https://app.example.com",
    }
    code = (
        "import json, django; django.setup(); from django.conf import settings as s; "
        "print(json.dumps({k: getattr(s, k) for k in ['SECURE_SSL_REDIRECT','SECURE_HSTS_SECONDS',"
        "'SECURE_HSTS_INCLUDE_SUBDOMAINS','SESSION_COOKIE_SECURE','CSRF_COOKIE_SECURE',"
        "'REFRESH_COOKIE_SECURE','SECURE_CONTENT_TYPE_NOSNIFF','DEBUG','ALLOWED_HOSTS',"
        "'CORS_ALLOWED_ORIGINS','CORS_ALLOW_ALL_ORIGINS','SECURE_PROXY_SSL_HEADER']}))"
    )
    out = subprocess.run(
        [
            sys.executable,
            "-c",
            "import os; os.environ['DJANGO_SETTINGS_MODULE']='config.settings';" + code,
        ],
        env=env,
        capture_output=True,
        text=True,
        cwd=settings.BASE_DIR,
        check=True,
    )
    live = json.loads(out.stdout)

    assert live["DEBUG"] is False
    assert live["SECURE_SSL_REDIRECT"] is True
    assert live["SECURE_HSTS_SECONDS"] >= 31536000 and live["SECURE_HSTS_INCLUDE_SUBDOMAINS"]
    assert (
        live["SESSION_COOKIE_SECURE"]
        and live["CSRF_COOKIE_SECURE"]
        and live["REFRESH_COOKIE_SECURE"]
    )
    assert live["SECURE_CONTENT_TYPE_NOSNIFF"] is True
    assert live["SECURE_PROXY_SSL_HEADER"] == ["HTTP_X_FORWARDED_PROTO", "https"]
    assert live["ALLOWED_HOSTS"] == ["api.example.com"] and "*" not in live["ALLOWED_HOSTS"]
    assert live["CORS_ALLOWED_ORIGINS"] == ["https://app.example.com"]
    assert live["CORS_ALLOW_ALL_ORIGINS"] is False


def test_production_refuses_to_start_without_a_secret_key_or_database():
    import os
    import subprocess
    import sys

    base = {k: v for k, v in os.environ.items() if not k.startswith(("DJANGO_", "DATABASE_"))}
    for missing, extra in (
        ("secret key", {"DATABASE_URL": "postgres://u:p@localhost/db"}),
        ("database", {"DJANGO_SECRET_KEY": "x" * 50}),
    ):
        res = subprocess.run(
            [
                sys.executable,
                "-c",
                "import os; os.environ['DJANGO_SETTINGS_MODULE']='config.settings';"
                "import django; django.setup()",
            ],
            env={**base, "DJANGO_DEBUG": "false", **extra},
            capture_output=True,
            text=True,
            cwd=settings.BASE_DIR,
        )
        assert res.returncode != 0, f"started without a {missing}"
