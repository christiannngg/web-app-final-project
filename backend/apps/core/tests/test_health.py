import pytest
from django.db import connection
from rest_framework.test import APIClient


@pytest.mark.django_db
def test_health_ok_without_auth():
    res = APIClient().get("/api/health/")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "database": "ok"}


def test_health_reports_503_when_db_down(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("db down")

    monkeypatch.setattr(connection, "cursor", boom)
    res = APIClient().get("/api/health/")
    assert res.status_code == 503
    assert res.json()["status"] == "error"
