from django.conf import settings
from rest_framework.permissions import BasePermission

CSRF_HEADER = "X-Requested-With"
CSRF_HEADER_VALUE = "flashcards-web"


class TrustedBrowserRequest(BasePermission):
    """CSRF protection for the endpoints that set or read the refresh cookie.

    Both must hold:
      1. The Origin header is one of our frontends (browsers set it; pages cannot fake it).
      2. A custom header is present. Another site cannot add it without a CORS preflight,
         which we refuse.
    The cookie is also SameSite=Strict, so this is defence in depth.
    """

    message = "This request didn't come from the app."

    def has_permission(self, request, view):
        return (
            request.headers.get("Origin") in settings.CSRF_TRUSTED_ORIGINS
            and request.headers.get(CSRF_HEADER) == CSRF_HEADER_VALUE
        )
