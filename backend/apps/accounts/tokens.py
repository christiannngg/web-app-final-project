"""Refresh tokens, grouped into sessions.

One login is one session. Every refresh replaces the token with a new one carrying the same session
id, so if an old token ever comes back we can end exactly that login.
"""

from datetime import timedelta
from uuid import uuid4

from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import aware_utcnow, get_md5_hash_password

from .models import User

SESSION_CLAIM = "sid"
# Two requests can arrive with the same token by accident (a browser that can't coordinate its
# tabs, a retried request). A replay this soon is refused but doesn't end the session.
REUSE_GRACE = timedelta(seconds=30)


class TokenAlreadyUsed(TokenError):
    """The refresh token is genuine and unexpired, but has been rotated or logged out."""

    def __init__(self, message: str, claims: dict):
        super().__init__(message)
        self.claims = claims


class SessionToken(RefreshToken):
    def check_blacklist(self):
        # Runs only after the signature and expiry checks pass, so forged tokens never get here.
        try:
            super().check_blacklist()
        except TokenError as exc:
            raise TokenAlreadyUsed(str(exc), dict(self.payload)) from exc

    @classmethod
    def for_session(cls, user: User, session_id: str | None = None) -> "SessionToken":
        """A refresh token for a new session, or the next one in an existing session."""
        token = cls.for_user(user)
        token[SESSION_CLAIM] = session_id or uuid4().hex
        # for_user() recorded the token before it had a session id.
        OutstandingToken.objects.filter(jti=token[api_settings.JTI_CLAIM]).update(token=str(token))
        return token


def revoke_session(claims: dict) -> None:
    """Revokes every refresh token still usable in the session these claims belong to."""
    session_id = claims.get(SESSION_CLAIM)
    if not session_id:
        return  # issued before tokens had session ids
    usable = OutstandingToken.objects.filter(
        user_id=claims.get(api_settings.USER_ID_CLAIM),
        blacklistedtoken__isnull=True,
        expires_at__gt=aware_utcnow(),
    )
    for row in usable:
        if SessionToken(row.token, verify=False).get(SESSION_CLAIM) == session_id:
            BlacklistedToken.objects.get_or_create(token=row)


def end_session_if_replayed(claims: dict) -> bool:
    """Call when a used token is presented again. True if it ended the session.

    A token rotated away a while ago should never come back. If it does, someone else has a copy,
    and we can't tell which holder is the thief, so the login ends for both (RFC 9700, 4.14.2).
    """
    used_at = (
        BlacklistedToken.objects.filter(token__jti=claims[api_settings.JTI_CLAIM])
        .values_list("blacklisted_at", flat=True)
        .first()
    )
    if used_at is None or aware_utcnow() - used_at < REUSE_GRACE:
        return False
    revoke_session(claims)
    return True


def user_for_token(token: RefreshToken) -> User | None:
    """The active user a refresh token belongs to, or None if it should no longer work.

    SimpleJWT only checks the password-change claim on access tokens, so we check it here too.
    """
    user = User.objects.filter(pk=token.get(api_settings.USER_ID_CLAIM), is_active=True).first()
    if user is None:
        return None
    if token.get(api_settings.REVOKE_TOKEN_CLAIM) != get_md5_hash_password(user.password):
        return None
    return user
