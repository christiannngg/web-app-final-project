import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import User

PASSWORD = "correct-horse-battery-staple"
# What a browser on our frontend sends with auth requests.
BROWSER_HEADERS = {"Origin": "http://localhost:5173", "X-Requested-With": "flashcards-web"}


@pytest.fixture(autouse=True)
def _isolated_settings(settings):
    """Tests must not depend on a developer's local .env."""
    settings.CSRF_TRUSTED_ORIGINS = ["http://localhost:5173"]
    settings.PROXY_SHARED_SECRET = ""
    settings.TRUST_X_REAL_IP = False


@pytest.fixture(autouse=True)
def _reset_rate_limits(request):
    if request.node.get_closest_marker("django_db"):
        request.getfixturevalue("db")
        cache.clear()


@pytest.fixture
def user(db):
    return User.objects.create_user("learner@example.com", PASSWORD)


@pytest.fixture
def browser():
    """An API client that behaves like our web app (and keeps cookies between requests)."""
    return APIClient(headers=BROWSER_HEADERS)
