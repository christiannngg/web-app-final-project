from datetime import timedelta
from io import StringIO

import pytest
from django.core.management import call_command
from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from apps.accounts.tokens import SessionToken
from apps.sharing.models import Notice

pytestmark = pytest.mark.django_db


def run(*args):
    out = StringIO()
    call_command("housekeeping", *args, stdout=out)
    return out.getvalue()


def test_expired_tokens_and_old_dismissed_notices_go_and_everything_else_stays(user):
    live = SessionToken.for_session(user)
    gone = SessionToken.for_session(user)
    OutstandingToken.objects.filter(jti=gone["jti"]).update(
        expires_at=timezone.now() - timedelta(days=1)
    )
    BlacklistedToken.objects.create(token=OutstandingToken.objects.get(jti=gone["jti"]))

    old = Notice.objects.create(
        user=user, kind="x", message="old", dismissed_at=timezone.now() - timedelta(days=91)
    )
    recent = Notice.objects.create(
        user=user, kind="x", message="recent", dismissed_at=timezone.now()
    )
    unread = Notice.objects.create(user=user, kind="x", message="unread")

    out = run()

    assert "Deleted 1 expired refresh tokens" in out and "Deleted 1 old notices" in out
    assert OutstandingToken.objects.filter(jti=live["jti"]).exists()
    assert not OutstandingToken.objects.filter(jti=gone["jti"]).exists()
    assert not BlacklistedToken.objects.exists()
    assert set(Notice.objects.values_list("pk", flat=True)) == {recent.pk, unread.pk}
    assert not Notice.objects.filter(pk=old.pk).exists()


def test_dry_run_deletes_nothing(user):
    token = SessionToken.for_session(user)
    OutstandingToken.objects.filter(jti=token["jti"]).update(
        expires_at=timezone.now() - timedelta(days=1)
    )

    assert "Would delete 1 expired refresh tokens" in run("--dry-run")
    assert OutstandingToken.objects.count() == 1
