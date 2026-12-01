from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import get_md5_hash_password

from .models import User


class TokenAlreadyUsed(TokenError):
    """The refresh token was valid once but has been rotated or logged out."""


class SessionToken(RefreshToken):
    def check_blacklist(self):
        try:
            super().check_blacklist()
        except TokenError as exc:
            raise TokenAlreadyUsed(str(exc)) from exc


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
