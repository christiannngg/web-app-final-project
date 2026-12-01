import pytest
from django.test import RequestFactory

from apps.core.client_ip import client_ip
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

LOGIN = "/api/auth/login/"


def attempt(browser, email="learner@example.com", password="wrong-password-here", **kwargs):
    return browser.post(LOGIN, {"email": email, "password": password}, format="json", **kwargs)


def test_sixth_login_attempt_in_a_minute_is_blocked_even_with_the_right_password(browser, user):
    assert [attempt(browser).status_code for _ in range(5)] == [401] * 5

    res = attempt(browser, password=PASSWORD)

    assert res.status_code == 429
    assert res.data["error"]["status"] == 429
    assert int(res["Retry-After"]) > 0


def test_changing_the_case_of_the_email_does_not_reset_the_limit(browser, user):
    for _ in range(5):
        attempt(browser)
    assert attempt(browser, email="LEARNER@Example.com").status_code == 429


def test_one_accounts_limit_does_not_lock_out_another(browser, user):
    for _ in range(6):
        attempt(browser)
    assert attempt(browser, email="someone.else@example.com").status_code == 401


def test_one_address_cannot_spray_many_accounts(browser):
    statuses = [attempt(browser, email=f"u{i}@example.com").status_code for i in range(21)]
    assert statuses == [401] * 20 + [429]


@pytest.mark.parametrize("header", ["X-Forwarded-For", "X-Vercel-Forwarded-For", "X-Real-IP"])
def test_spoofed_ip_headers_do_not_bypass_the_limit(browser, user, header):
    for i in range(5):
        attempt(browser, headers={header: f"10.0.0.{i}"})
    assert attempt(browser, headers={header: "10.0.0.99"}).status_code == 429


def test_registration_is_limited(browser):
    statuses = [
        browser.post(
            "/api/auth/register/",
            {"email": f"u{i}@example.com", "password": PASSWORD},
            format="json",
        ).status_code
        for i in range(11)
    ]
    assert statuses == [201] * 10 + [429]


HEADERS = {
    "X-Real-IP": "2.2.2.2",
    "X-Vercel-Forwarded-For": "1.1.1.1",
    "X-Forwarded-For": "9.9.9.9",
}


@pytest.mark.parametrize(
    "trust_real_ip, secret, sent_secret, expected",
    [
        (False, "", None, "127.0.0.1"),  # local development
        (True, "", None, "2.2.2.2"),  # straight to Railway
        (True, "s3cret", None, "2.2.2.2"),  # bypassing Vercel: visitor header ignored
        (True, "s3cret", "wrong", "2.2.2.2"),
        (True, "", "", "2.2.2.2"),  # no secret configured: never believe the visitor header
        (True, "s3cret", "s3cret", "1.1.1.1"),  # through Vercel
    ],
)
def test_client_ip(settings, trust_real_ip, secret, sent_secret, expected):
    settings.TRUST_X_REAL_IP = trust_real_ip
    settings.PROXY_SHARED_SECRET = secret
    headers = dict(HEADERS)
    if sent_secret is not None:
        headers["X-Origin-Secret"] = sent_secret

    assert client_ip(RequestFactory().get("/", headers=headers)) == expected
