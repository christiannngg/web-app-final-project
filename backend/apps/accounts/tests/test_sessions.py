from datetime import timedelta

import jwt
import pytest
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.tokens import SessionToken
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

REFRESH = "/api/auth/refresh/"
LOGOUT = "/api/auth/logout/"
ME = "/api/me/"
COOKIE = "flashcards_refresh"


@pytest.fixture
def session(browser, user):
    """A logged-in browser and the login response."""
    res = browser.post(
        "/api/auth/login/", {"email": user.email, "password": PASSWORD}, format="json"
    )
    assert res.status_code == 200
    return browser, res


def bearer(token):
    return APIClient(headers={"Authorization": f"Bearer {token}"})


def tampered(token: str) -> str:
    """Same signature, different payload (claims to be user 999999)."""
    header, _, signature = token.split(".")
    claims = jwt.decode(token, options={"verify_signature": False})
    claims["user_id"] = "999999"
    payload = jwt.encode(claims, "x" * 40, algorithm="HS256").split(".")[1]
    return f"{header}.{payload}.{signature}"


def expired(token):
    token.set_exp(lifetime=-timedelta(seconds=1))
    return str(token)


# --- /me/ -------------------------------------------------------------------------------------


def test_me_requires_authentication():
    res = APIClient().get(ME)
    assert res.status_code == 401
    assert res.data["error"]["message"] == "Please log in to continue."


def test_me_with_a_valid_token(session, user):
    _, login = session
    res = bearer(login.data["access"]).get(ME)
    assert res.status_code == 200
    assert res.data == {"id": user.id, "email": user.email, "is_staff": False}


def test_the_cookie_alone_does_not_authenticate_api_calls(session):
    browser, _ = session
    assert browser.get(ME).status_code == 401


def test_me_rejects_expired_tampered_and_wrong_type_tokens(session, user):
    _, login = session
    unsigned = jwt.encode(
        jwt.decode(login.data["access"], options={"verify_signature": False}),
        key=None,
        algorithm="none",
    )
    bad = [
        expired(AccessToken.for_user(user)),
        tampered(login.data["access"]),
        unsigned,
        login.cookies[COOKIE].value,  # a refresh token is not an access token
        "not-a-token",
    ]
    for token in bad:
        assert bearer(token).get(ME).status_code == 401, token


def test_password_change_revokes_access_and_refresh_tokens(session, user):
    browser, login = session
    user.set_password("a-completely-new-passphrase")
    user.save()

    assert bearer(login.data["access"]).get(ME).status_code == 401
    assert browser.post(REFRESH).status_code == 401


# --- refresh ----------------------------------------------------------------------------------


def test_refresh_rotates_the_cookie(session, user):
    browser, login = session
    old = login.cookies[COOKIE].value

    res = browser.post(REFRESH)

    assert res.status_code == 200
    assert res.data["user"]["id"] == user.id
    assert res.cookies[COOKIE].value != old
    assert bearer(res.data["access"]).get(ME).status_code == 200
    assert browser.post(REFRESH).status_code == 200  # the new cookie works too


def test_a_used_refresh_token_is_rejected_without_clearing_the_cookie(session):
    browser, login = session
    old = login.cookies[COOKIE].value
    current = browser.post(REFRESH).cookies[COOKIE].value

    browser.cookies[COOKIE] = old
    res = browser.post(REFRESH)

    assert res.status_code == 401
    assert res.data["error"]["code"] == "session_expired"
    # Another tab may hold the newer cookie, so the response must not delete it.
    assert COOKIE not in res.cookies
    browser.cookies[COOKIE] = current
    assert browser.post(REFRESH).status_code == 200


def test_refresh_without_a_cookie_is_a_quiet_204(browser):
    res = browser.post(REFRESH)
    assert res.status_code == 204
    assert not res.content


@pytest.mark.parametrize("kind", ["expired", "tampered", "garbage", "access"])
def test_unusable_refresh_tokens_are_rejected_and_cleared(session, user, kind):
    browser, login = session
    browser.cookies[COOKIE] = {
        "expired": lambda: expired(SessionToken.for_user(user)),
        "tampered": lambda: tampered(login.cookies[COOKIE].value),
        "garbage": lambda: "garbage",
        "access": lambda: login.data["access"],
    }[kind]()

    res = browser.post(REFRESH)

    assert res.status_code == 401
    assert res.cookies[COOKIE].value == ""
    assert res.cookies[COOKIE]["max-age"] == 0


@pytest.mark.parametrize("change", ["deactivate", "delete"])
def test_refresh_fails_for_a_disabled_or_deleted_account(session, user, change):
    browser, _ = session
    if change == "delete":
        user.delete()
    else:
        user.is_active = False
        user.save()

    assert browser.post(REFRESH).status_code == 401


# --- logout -----------------------------------------------------------------------------------


def test_logout_revokes_the_refresh_token_and_clears_the_cookie(session):
    browser, login = session
    old = login.cookies[COOKIE].value

    res = browser.post(LOGOUT)

    assert res.status_code == 204
    assert res.cookies[COOKIE].value == ""
    assert res.cookies[COOKIE]["path"] == "/api/auth/"
    browser.cookies[COOKIE] = old  # someone who copied the cookie earlier gets nothing
    assert browser.post(REFRESH).status_code == 401


@pytest.mark.parametrize("cookie", [None, "garbage"])
def test_logout_always_succeeds(browser, cookie):
    if cookie:
        browser.cookies[COOKIE] = cookie
    assert browser.post(LOGOUT).status_code == 204
