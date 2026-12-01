import importlib

import pytest
from django.urls import clear_url_caches

import config.urls
from apps.accounts.models import User
from conftest import PASSWORD

pytestmark = pytest.mark.django_db


@pytest.fixture
def admin_enabled(settings):
    """Rebuilds the URL table with the admin switched on or off."""

    def switch(value):
        settings.ADMIN_ENABLED = value
        importlib.reload(config.urls)
        clear_url_caches()

    original = settings.ADMIN_ENABLED
    yield switch
    switch(original)


def test_admin_is_absent_when_disabled(client, admin_enabled):
    admin_enabled(False)
    assert client.get("/admin/login/").status_code == 404


def test_admin_user_pages_work_with_email_accounts(client, admin_enabled):
    admin_enabled(True)
    client.force_login(User.objects.create_superuser("admin@example.com", PASSWORD))
    other = User.objects.create_user("learner@example.com", PASSWORD)

    for path in ["", "add/", f"{other.id}/change/", "?q=learner"]:
        assert client.get(f"/admin/accounts/user/{path}").status_code == 200, path

    res = client.post(
        "/admin/accounts/user/add/",
        {
            "email": "Added@Example.com",
            "usable_password": "true",
            "password1": PASSWORD,
            "password2": PASSWORD,
        },
    )
    assert res.status_code == 302
    assert User.objects.filter(email="added@example.com").exists()
