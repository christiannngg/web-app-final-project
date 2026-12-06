import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from conftest import BROWSER_HEADERS, PASSWORD

pytestmark = pytest.mark.django_db

REGISTER = "/api/auth/register/"
LOGIN = "/api/auth/login/"
COOKIE = "flashcards_refresh"


def test_register_creates_account_and_starts_a_session(browser):
    res = browser.post(REGISTER, {"email": "New@Example.com", "password": PASSWORD}, format="json")

    assert res.status_code == 201
    assert res.data["user"]["email"] == "new@example.com"
    # An explicit allowlist: nothing else about the account (hash, flags) ever reaches the client.
    assert set(res.data["user"]) == {
        "id",
        "email",
        "is_staff",
        "display_name",
        "timezone",
        "daily_goal",
        "reminder_enabled",
        "reminder_hour",
        "avatar_url",
        "avatar_alt",
    }
    assert res.data["access"]
    assert "refresh" not in res.data
    assert PASSWORD not in res.content.decode()
    assert User.objects.get().password.startswith("argon2$")


def test_refresh_cookie_is_locked_down(browser, settings):
    settings.REFRESH_COOKIE_SECURE = True
    res = browser.post(REGISTER, {"email": "a@example.com", "password": PASSWORD}, format="json")

    cookie = res.cookies[COOKIE]
    assert cookie["httponly"]
    assert cookie["secure"]
    assert cookie["samesite"] == "Strict"
    assert cookie["path"] == "/api/auth/"
    assert int(cookie["max-age"]) == 7 * 24 * 3600
    assert res["Cache-Control"] == "no-store"


@pytest.mark.parametrize(
    "password, expected",
    [
        ("Xy7!pq", "at least 10 characters"),
        ("password123", "too common"),
        ("84920175639201", "entirely numeric"),
        ("margaret.hamilton", "too similar"),
        ("x" * 129, "no more than 128"),
    ],
)
def test_register_rejects_weak_passwords(browser, password, expected):
    res = browser.post(
        REGISTER,
        {"email": "margaret.hamilton@example.com", "password": password},
        format="json",
    )

    assert res.status_code == 400
    assert expected in " ".join(res.data["error"]["fields"]["password"])
    assert not User.objects.exists()


def test_register_rejects_a_duplicate_email_in_any_case(browser, user):
    res = browser.post(
        REGISTER, {"email": "Learner@Example.com", "password": PASSWORD}, format="json"
    )
    assert res.status_code == 400
    assert "already exists" in res.data["error"]["fields"]["email"][0]
    assert User.objects.count() == 1


@pytest.mark.parametrize(
    "payload, field",
    [
        ({}, "email"),
        ({"email": "not-an-email", "password": PASSWORD}, "email"),
        ({"email": "a@example.com"}, "password"),
        ({"email": "a@example.com", "password": ""}, "password"),
    ],
)
def test_register_reports_errors_per_field(browser, payload, field):
    res = browser.post(REGISTER, payload, format="json")
    assert res.status_code == 400
    assert field in res.data["error"]["fields"]


def test_register_cannot_grant_itself_staff(browser):
    res = browser.post(
        REGISTER,
        {"email": "a@example.com", "password": PASSWORD, "is_staff": True, "is_superuser": True},
        format="json",
    )
    assert res.status_code == 201
    created = User.objects.get()
    assert not created.is_staff and not created.is_superuser


def test_login(browser, user):
    res = browser.post(LOGIN, {"email": "LEARNER@example.com", "password": PASSWORD}, format="json")

    assert res.status_code == 200
    assert res.data["user"]["id"] == user.id
    assert res.data["access"]
    assert res.cookies[COOKIE].value
    user.refresh_from_db()
    assert user.last_login is not None


@pytest.mark.parametrize(
    "email, password",
    [
        ("learner@example.com", "wrong-password-here"),
        ("nobody@example.com", PASSWORD),
        ("learner@example.com", f" {PASSWORD} "),
    ],
)
def test_bad_credentials_give_one_generic_401(browser, user, email, password):
    res = browser.post(LOGIN, {"email": email, "password": password}, format="json")

    assert res.status_code == 401
    assert res.data["error"] == {
        "status": 401,
        "code": "invalid_credentials",
        "message": "Email or password is incorrect.",
    }
    assert COOKIE not in res.cookies


def test_inactive_user_cannot_log_in(browser, user):
    user.is_active = False
    user.save()
    res = browser.post(LOGIN, {"email": user.email, "password": PASSWORD}, format="json")
    assert res.status_code == 401
    assert res.data["error"]["code"] == "invalid_credentials"


def test_a_stale_access_token_does_not_block_login(browser, user):
    res = browser.post(
        LOGIN,
        {"email": user.email, "password": PASSWORD},
        format="json",
        headers={"Authorization": "Bearer garbage"},
    )
    assert res.status_code == 200


@pytest.mark.parametrize("path", [REGISTER, LOGIN, "/api/auth/refresh/", "/api/auth/logout/"])
@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Origin": BROWSER_HEADERS["Origin"]},
        {"X-Requested-With": "flashcards-web"},
        {"Origin": "https://evil.example", "X-Requested-With": "flashcards-web"},
        {"Origin": "null", "X-Requested-With": "flashcards-web"},
    ],
)
def test_cross_site_requests_are_refused(path, headers, user):
    res = APIClient(headers=headers).post(
        path, {"email": user.email, "password": PASSWORD}, format="json"
    )
    assert res.status_code == 403
    assert COOKIE not in res.cookies


@pytest.mark.parametrize("path", [REGISTER, LOGIN])
def test_a_non_object_body_is_a_400_not_a_crash(browser, path):
    res = browser.post(path, ["not", "an", "object"], format="json")
    assert res.status_code == 400
