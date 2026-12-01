import pytest
from django.core.management import CommandError, call_command
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import User
from conftest import PASSWORD

pytestmark = pytest.mark.django_db

SUMMARY = "/api/moderation/summary/"


def signed_in(user) -> APIClient:
    return APIClient(headers={"Authorization": f"Bearer {AccessToken.for_user(user)}"})


@pytest.fixture
def admin():
    return User.objects.create_user("admin@example.com", PASSWORD, is_staff=True)


def test_visitors_are_asked_to_log_in():
    assert APIClient().get(SUMMARY).status_code == 401


def test_learners_are_refused(user):
    res = signed_in(user).get(SUMMARY)

    assert res.status_code == 403
    assert res.data["error"]["message"] == "You don't have permission to do that."


def test_admins_get_the_summary(admin, user):
    res = signed_in(admin).get(SUMMARY)

    assert res.status_code == 200
    assert res.data == {"users": 2, "admins": 1}


def test_losing_the_role_takes_effect_on_the_next_request(admin):
    client = signed_in(admin)
    assert client.get(SUMMARY).status_code == 200

    admin.is_staff = False
    admin.save()

    assert client.get(SUMMARY).status_code == 403


def test_nobody_can_make_themselves_an_admin_by_registering(browser):
    res = browser.post(
        "/api/auth/register/",
        {
            "email": "sneaky@example.com",
            "password": PASSWORD,
            "is_staff": True,
            "is_superuser": True,
        },
        format="json",
    )

    assert res.status_code == 201
    assert res.data["user"]["is_staff"] is False
    created = User.objects.get(email="sneaky@example.com")
    assert not created.is_staff
    assert not created.is_superuser


def test_set_admin_grants_and_removes_the_role(user):
    call_command("set_admin", "  LEARNER@example.com ")
    user.refresh_from_db()
    assert user.is_staff
    assert not user.is_superuser

    call_command("set_admin", user.email, "--remove")
    user.refresh_from_db()
    assert not user.is_staff


def test_set_admin_reports_an_unknown_email():
    with pytest.raises(CommandError, match="No account"):
        call_command("set_admin", "nobody@example.com")
