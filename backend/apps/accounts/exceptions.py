from rest_framework.exceptions import AuthenticationFailed


class InvalidCredentials(AuthenticationFailed):
    default_detail = "Email or password is incorrect."
    default_code = "invalid_credentials"


class SessionExpired(AuthenticationFailed):
    default_detail = "Your session has expired. Please log in again."
    default_code = "session_expired"
