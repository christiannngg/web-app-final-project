from datetime import timedelta

import jwt
import pytest
from django.db.models import F
from rest_framework.test import APIClient
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.tokens import RETRY_LEEWAY, REUSE_GRACE, SessionToken
from conftest import BROWSER_HEADERS, PASSWORD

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


def claims(token: str) -> dict:
    return jwt.decode(token, options={"verify_signature": False})


def with_longer_life(token: str) -> str:
    """Pushes the expiry a year out, keeping the original signature."""
    header, _, signature = token.split(".")
    edited = claims(token) | {"exp": claims(token)["exp"] + 31_536_000}
    payload = jwt.encode(edited, "x" * 40, algorithm="HS256").split(".")[1]
    return f"{header}.{payload}.{signature}"


def signed_by_someone_else(token: str) -> str:
    return jwt.encode(claims(token), "not-the-server-key-" * 3, algorithm="HS256")


def let_the_retry_leeway_pass():
    BlacklistedToken.objects.update(blacklisted_at=F("blacklisted_at") - RETRY_LEEWAY)


def let_the_grace_period_pass():
    BlacklistedToken.objects.update(blacklisted_at=F("blacklisted_at") - REUSE_GRACE)


def log_in(user):
    """Another device: its own browser and session."""
    device = APIClient(headers=BROWSER_HEADERS)
    res = device.post(
        "/api/auth/login/", {"email": user.email, "password": PASSWORD}, format="json"
    )
    assert res.status_code == 200
    return device, res.cookies[COOKIE].value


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
    assert (res.data["id"], res.data["email"], res.data["is_staff"]) == (user.id, user.email, False)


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
        with_longer_life(login.data["access"]),
        signed_by_someone_else(login.data["access"]),
        login.data["access"].rsplit(".", 1)[0] + ".",  # signature removed
        unsigned,
        login.cookies[COOKIE].value,  # a refresh token is not an access token
        "not-a-token",
    ]
    for token in bad:
        assert bearer(token).get(ME).status_code == 401, token


def test_tokens_are_short_lived(session):
    _, login = session
    access = claims(login.data["access"])
    refresh = claims(login.cookies[COOKIE].value)

    assert access["exp"] - access["iat"] == 15 * 60
    assert refresh["exp"] - refresh["iat"] == 7 * 24 * 60 * 60
    assert login.cookies[COOKIE]["max-age"] == 7 * 24 * 60 * 60


def test_an_expired_access_token_is_replaced_by_refreshing(session, user):
    browser, _ = session
    assert bearer(expired(AccessToken.for_user(user))).get(ME).status_code == 401

    renewed = browser.post(REFRESH).data["access"]

    assert bearer(renewed).get(ME).status_code == 200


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

    let_the_retry_leeway_pass()
    browser.cookies[COOKIE] = old
    res = browser.post(REFRESH)

    assert res.status_code == 401
    assert res.data["error"]["code"] == "session_expired"
    # Another tab may hold the newer cookie, so the response must not delete it.
    assert COOKIE not in res.cookies
    browser.cookies[COOKIE] = current
    assert browser.post(REFRESH).status_code == 200


def test_a_refresh_whose_answer_was_lost_can_be_repeated_right_away(session, user):
    """A page reloaded mid-refresh keeps the old cookie; the retry must not log the user out."""
    browser, login = session
    old = login.cookies[COOKIE].value
    browser.post(REFRESH)  # the browser never saw this answer

    browser.cookies[COOKIE] = old
    res = browser.post(REFRESH)

    assert res.status_code == 200
    assert res.data["user"]["id"] == user.id
    assert claims(res.cookies[COOKIE].value)["sid"] == claims(old)["sid"]  # same session
    assert bearer(res.data["access"]).get(ME).status_code == 200
    assert browser.post(REFRESH).status_code == 200  # and the new cookie carries on


def test_the_retry_leeway_does_not_help_a_replay_after_it_has_passed(session):
    browser, login = session
    old = login.cookies[COOKIE].value
    browser.post(REFRESH)
    let_the_retry_leeway_pass()

    browser.cookies[COOKIE] = old
    assert browser.post(REFRESH).status_code == 401


def test_refresh_without_a_cookie_is_a_quiet_204(browser):
    res = browser.post(REFRESH)
    assert res.status_code == 204
    assert not res.content


# --- replayed refresh tokens ------------------------------------------------------------------


def test_rotation_keeps_the_session_id_and_each_login_gets_its_own(session, user):
    browser, login = session
    first = claims(login.cookies[COOKIE].value)["sid"]

    rotated = claims(browser.post(REFRESH).cookies[COOKIE].value)["sid"]
    _, other_device = log_in(user)

    assert rotated == first
    assert claims(other_device)["sid"] != first


def test_replaying_an_old_token_ends_that_session_only(session, user):
    browser, login = session
    stolen = login.cookies[COOKIE].value
    other_device, _ = log_in(user)
    # Someone else uses the stolen token first and carries the session on.
    thief = APIClient(headers=BROWSER_HEADERS)
    thief.cookies[COOKIE] = stolen
    assert thief.post(REFRESH).status_code == 200
    assert thief.post(REFRESH).status_code == 200
    let_the_grace_period_pass()

    res = browser.post(REFRESH)  # the owner now presents the same old token

    assert res.status_code == 401
    assert res.cookies[COOKIE]["max-age"] == 0
    assert thief.post(REFRESH).status_code == 401
    assert other_device.post(REFRESH).status_code == 200


@pytest.mark.parametrize("forge", [tampered, signed_by_someone_else, with_longer_life])
def test_a_forged_copy_of_an_old_token_cannot_end_a_session(session, forge):
    browser, login = session
    old = login.cookies[COOKIE].value
    current = browser.post(REFRESH).cookies[COOKIE].value
    let_the_grace_period_pass()

    browser.cookies[COOKIE] = forge(old)
    assert browser.post(REFRESH).status_code == 401

    browser.cookies[COOKIE] = current
    assert browser.post(REFRESH).status_code == 200


def test_logging_out_with_a_stale_token_still_ends_the_session(session):
    browser, login = session
    old = login.cookies[COOKIE].value
    current = browser.post(REFRESH).cookies[COOKIE].value

    browser.cookies[COOKIE] = old
    assert browser.post(LOGOUT).status_code == 204

    browser.cookies[COOKIE] = current
    assert browser.post(REFRESH).status_code == 401


def test_a_token_issued_before_session_ids_still_refreshes(browser, user):
    browser.cookies[COOKIE] = str(SessionToken.for_user(user))

    res = browser.post(REFRESH)

    assert res.status_code == 200
    assert claims(res.cookies[COOKIE].value)["sid"]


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
