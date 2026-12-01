from types import SimpleNamespace

import pytest
from django.contrib.auth.models import AnonymousUser

from apps.accounts.models import User
from apps.core.permissions import IsAdmin, IsOwner

pytestmark = pytest.mark.django_db

VIEW = SimpleNamespace()


@pytest.fixture
def people():
    return SimpleNamespace(
        anonymous=AnonymousUser(),
        learner=User.objects.create_user("learner@example.com"),
        other=User.objects.create_user("other@example.com"),
        admin=User.objects.create_user("admin@example.com", is_staff=True),
        disabled_admin=User.objects.create_user("gone@example.com", is_staff=True, is_active=False),
    )


def allowed(permission, user, obj=None, view=VIEW):
    """Runs both checks, in the order DRF runs them."""
    request = SimpleNamespace(user=user)
    check = permission()
    if not check.has_permission(request, view):
        return False
    return obj is None or check.has_object_permission(request, view, obj)


@pytest.mark.parametrize(
    "who, expected",
    [("anonymous", False), ("learner", False), ("admin", True), ("disabled_admin", False)],
)
def test_is_admin(people, who, expected):
    assert allowed(IsAdmin, getattr(people, who)) is expected


@pytest.mark.parametrize(
    "who, expected",
    [("anonymous", False), ("learner", True), ("other", False), ("admin", False)],
)
def test_is_owner(people, who, expected):
    deck = SimpleNamespace(owner=people.learner)
    assert allowed(IsOwner, getattr(people, who), deck) is expected


@pytest.mark.parametrize(
    "owner_field, build",
    [
        ("user", lambda owner: SimpleNamespace(user=owner)),
        ("deck.owner", lambda owner: SimpleNamespace(deck=SimpleNamespace(owner=owner))),
    ],
)
def test_is_owner_follows_the_views_owner_field(people, owner_field, build):
    view = SimpleNamespace(owner_field=owner_field)
    obj = build(people.learner)

    assert allowed(IsOwner, people.learner, obj, view)
    assert not allowed(IsOwner, people.other, obj, view)


@pytest.mark.parametrize(
    "obj", [SimpleNamespace(), SimpleNamespace(owner=None)], ids=["no field", "no owner"]
)
def test_is_owner_refuses_objects_without_an_owner(people, obj):
    assert not allowed(IsOwner, people.learner, obj)


def test_is_owner_never_matches_an_anonymous_visitor(people):
    obj = SimpleNamespace(owner=people.anonymous)
    assert not allowed(IsOwner, people.anonymous, obj)


@pytest.mark.parametrize(
    "who, expected",
    [("anonymous", False), ("learner", True), ("other", False), ("admin", True)],
)
def test_admins_or_the_owner(people, who, expected):
    deck = SimpleNamespace(owner=people.learner)
    assert allowed(IsAdmin | IsOwner, getattr(people, who), deck) is expected
