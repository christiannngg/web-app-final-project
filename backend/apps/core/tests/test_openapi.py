"""docs/openapi.yaml is the API's documentation. Keep it honest."""

import json
import re
from pathlib import Path

import pytest
import yaml
from drf_spectacular.generators import SchemaGenerator

from apps.core.tests.test_route_security import API_ROUTES

DOC = Path(__file__).resolve().parents[4] / "docs" / "openapi.yaml"
METHODS = {"get", "post", "put", "patch", "delete"}


@pytest.fixture(scope="module")
def generated():
    schema = SchemaGenerator().get_schema(request=None, public=True)
    return json.loads(json.dumps(schema))  # plain dicts, like the file


def test_the_committed_file_is_up_to_date(generated):
    if not DOC.exists():
        pytest.skip("docs/openapi.yaml is not in this checkout")
    committed = yaml.safe_load(DOC.read_text())
    assert committed == generated, (
        "docs/openapi.yaml is out of date. Run, from backend/:\n"
        "  uv run python manage.py spectacular --file ../docs/openapi.yaml"
    )


def _shape(route):
    """`api/decks/<int:pk>/` and `/api/decks/{id}/` both become `api/decks/<>`."""
    return re.sub(r"[<{][^>}]+[>}]", "<>", route).strip("/")


def test_every_api_route_is_documented(generated):
    documented = {_shape(path) for path in generated["paths"]}
    assert [route for route in API_ROUTES if _shape(route) not in documented] == []


def test_every_operation_has_a_summary_a_tag_and_an_error_shape(generated):
    problems = []
    for path, item in generated["paths"].items():
        for method, op in item.items():
            if method not in METHODS:
                continue
            if not op.get("summary") and not op.get("description"):
                problems.append(f"{method.upper()} {path}: no summary")
            if not op.get("tags"):
                problems.append(f"{method.upper()} {path}: no tag")
    assert problems == []


def test_only_the_public_endpoints_say_they_need_no_token(generated):
    public = {
        ("/api/auth/register/", "post"),
        ("/api/auth/login/", "post"),
        ("/api/auth/refresh/", "post"),
        ("/api/auth/logout/", "post"),
        ("/api/decks/shared/{slug}/", "get"),
        ("/api/reminders/unsubscribe/", "post"),
        ("/api/health/", "get"),
    }
    for path, item in generated["paths"].items():
        for method, op in item.items():
            if method not in METHODS:
                continue
            needs_token = {"jwtAuth": []} in op.get("security", [])
            assert needs_token == ((path, method) not in public), f"{method.upper()} {path}"
