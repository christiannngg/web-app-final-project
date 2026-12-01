import pytest
from django.db import IntegrityError, connection

from apps.accounts.models import User
from conftest import PASSWORD

pytestmark = pytest.mark.django_db


def test_password_is_stored_as_an_argon2_hash(user):
    with connection.cursor() as cursor:
        cursor.execute("SELECT password FROM accounts_user WHERE id = %s", [user.id])
        stored = cursor.fetchone()[0]
    assert stored.startswith("argon2$argon2id$")
    assert PASSWORD not in stored
    assert user.check_password(PASSWORD)


def test_email_is_normalised(db):
    created = User.objects.create_user("  Mixed.Case@Example.COM ", PASSWORD)
    assert created.email == "mixed.case@example.com"
    assert User.objects.get_by_natural_key("MIXED.case@example.com") == created


def test_email_is_unique_regardless_of_case(user):
    with pytest.raises(IntegrityError):
        User.objects.create_user("LEARNER@example.com", PASSWORD)


def test_email_is_required(db):
    with pytest.raises(ValueError):
        User.objects.create_user("", PASSWORD)


def test_regular_users_are_not_staff(user):
    assert not user.is_staff
    assert not user.is_superuser


def test_create_superuser(db):
    admin = User.objects.create_superuser("admin@example.com", PASSWORD)
    assert admin.is_staff and admin.is_superuser
    with pytest.raises(ValueError):
        User.objects.create_superuser("other@example.com", PASSWORD, is_staff=False)
