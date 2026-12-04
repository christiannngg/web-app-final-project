"""Rate limits for the auth endpoints. Counters live in the database cache."""

import hashlib
from collections.abc import Mapping

from rest_framework.throttling import SimpleRateThrottle

from apps.core.client_ip import client_ip

from .models import normalize_email


class ClientIPThrottle(SimpleRateThrottle):
    def get_ident(self, request):
        return client_ip(request)

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginAccountThrottle(ClientIPThrottle):
    """Slows password guessing against one account from one address."""

    scope = "login"

    def get_cache_key(self, request, view):
        data = request.data
        email = data.get("email") if isinstance(data, Mapping) else None
        ident = f"{self.get_ident(request)}|{normalize_email(str(email or ''))}"
        digest = hashlib.sha256(ident.encode()).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": digest}


class LoginIPThrottle(ClientIPThrottle):
    """Slows one address trying many accounts."""

    scope = "login_ip"


class RegisterThrottle(ClientIPThrottle):
    scope = "register"


class SessionThrottle(ClientIPThrottle):
    """Token refresh and logout."""

    scope = "session"


class PasswordChangeThrottle(SimpleRateThrottle):
    """A stolen access token must not be able to guess the current password quickly."""

    scope = "password"

    def get_cache_key(self, request, view):
        if not request.user.is_authenticated:
            return None
        return self.cache_format % {"scope": self.scope, "ident": request.user.pk}
