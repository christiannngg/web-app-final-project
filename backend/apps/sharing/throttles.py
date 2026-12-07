from rest_framework.throttling import SimpleRateThrottle

from apps.core.client_ip import client_ip


class PublicDeckThrottle(SimpleRateThrottle):
    """The public page needs no login, so limit it by address."""

    scope = "public_deck"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": client_ip(request)}


class _PerAccount(SimpleRateThrottle):
    def get_cache_key(self, request, view):
        if not request.user.is_authenticated:
            return None
        return self.cache_format % {"scope": self.scope, "ident": request.user.pk}


class CloneThrottle(_PerAccount):
    scope = "clone"


class ReportThrottle(_PerAccount):
    scope = "report"


class ShareThrottle(_PerAccount):
    scope = "share"
