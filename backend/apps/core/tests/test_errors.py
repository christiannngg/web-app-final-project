import pytest
from rest_framework import exceptions
from rest_framework.test import APIClient

from apps.core.exceptions import api_exception_handler


@pytest.mark.parametrize(
    ("exc", "status"),
    [
        (exceptions.NotFound(), 404),
        (exceptions.NotAuthenticated(), 401),
        (exceptions.PermissionDenied(), 403),
        (exceptions.Throttled(), 429),
    ],
)
def test_error_shape_has_friendly_message(exc, status):
    res = api_exception_handler(exc, {})
    assert res.status_code == status
    err = res.data["error"]
    assert err["status"] == status
    assert err["message"] and "Traceback" not in err["message"]


def test_validation_errors_expose_fields():
    res = api_exception_handler(exceptions.ValidationError({"title": ["Too short."]}), {})
    assert res.status_code == 400
    assert res.data["error"]["fields"] == {"title": ["Too short."]}


@pytest.mark.django_db
def test_unknown_route_is_not_leaky():
    res = APIClient().get("/api/nope/")
    assert res.status_code == 404
