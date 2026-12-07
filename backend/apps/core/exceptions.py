"""One error shape for the whole API, so the frontend can map it to friendly messages.

{"error": {"status": 400, "code": "validation_error", "message": "...", "fields": {...}}}
"""

from rest_framework import status
from rest_framework.views import exception_handler

DEFAULT_MESSAGES = {
    400: "Some of the information you entered isn't valid.",
    401: "Please log in to continue.",
    403: "You don't have permission to do that.",
    404: "We couldn't find what you were looking for.",
    405: "That action isn't supported.",
    413: "That file is too large.",
    429: "Too many requests. Please wait a moment and try again.",
}

# More specific than the status alone.
CODE_MESSAGES = {
    "invalid_credentials": "Email or password is incorrect.",
    "session_expired": "Your session has expired. Please log in again.",
    "ai_timeout": "The AI took too long to answer. Try again with fewer notes.",
    "ai_unavailable": (
        "The AI service isn't available right now. You can still add cards by hand or paste "
        "question and answer pairs with Bulk add."
    ),
    "ai_bad_output": "The AI's answer couldn't be used. Try again, or shorten your notes.",
    "ai_quota": "You've used today's AI generations. They reset tomorrow.",
    "sharing_locked": "An admin unpublished this deck, so it can't be shared right now.",
}


def api_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None  # unhandled -> Django returns a 500 (no stack trace when DEBUG is off)

    code = response.status_code
    data = response.data
    fields = None
    if code == status.HTTP_400_BAD_REQUEST and isinstance(data, dict):
        fields = {k: v for k, v in data.items()}
    elif code == status.HTTP_400_BAD_REQUEST and isinstance(data, list):
        fields = {"non_field_errors": data}

    error_code = getattr(exc, "default_code", "error")
    message = CODE_MESSAGES.get(error_code) or DEFAULT_MESSAGES.get(code, "Something went wrong.")

    response.data = {
        "error": {
            "status": code,
            "code": error_code,
            "message": message,
            **({"fields": fields} if fields else {}),
        }
    }
    return response
