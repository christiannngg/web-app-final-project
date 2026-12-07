"""What can go wrong, each with its own code so the app can say something specific."""

from rest_framework import status
from rest_framework.exceptions import APIException


class AiTimeout(APIException):
    status_code = status.HTTP_504_GATEWAY_TIMEOUT
    default_detail = "The AI took too long to answer. Try again with fewer notes."
    default_code = "ai_timeout"


class AiUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "The AI service isn't available right now."
    default_code = "ai_unavailable"


class AiBadOutput(APIException):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_detail = "The AI's answer couldn't be used."
    default_code = "ai_bad_output"


class AiQuotaExceeded(APIException):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    default_detail = "You've used today's AI generations."
    default_code = "ai_quota"


# Used by the provider layer; the views turn them into the API errors above.
class ProviderTimeout(Exception):
    pass


class ProviderDown(Exception):
    """Unreachable, rejected our key, out of credit, or a server error. Nothing the user can fix."""


class ProviderBadOutput(Exception):
    pass
