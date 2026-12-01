from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.db import transaction
from rest_framework import status
from rest_framework.generics import RetrieveAPIView
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError

from apps.core.permissions import IsAdmin

from .cookies import clear_refresh_cookie, set_refresh_cookie
from .exceptions import SessionExpired
from .models import User
from .permissions import TrustedBrowserRequest
from .serializers import LoginSerializer, RegisterSerializer, UserSerializer
from .throttles import LoginAccountThrottle, LoginIPThrottle, RegisterThrottle, SessionThrottle
from .tokens import (
    SESSION_CLAIM,
    SessionToken,
    TokenAlreadyUsed,
    end_session_if_replayed,
    revoke_session,
    user_for_token,
)


class CookieAuthView(APIView):
    """Base for the public endpoints that issue or consume the refresh cookie."""

    # A stale access token in the request must not block logging in or out.
    authentication_classes = []
    permission_classes = [TrustedBrowserRequest]

    def get_authenticate_header(self, request):
        # Without this DRF would turn our 401s into 403s.
        return 'Bearer realm="api"'


def session_response(user, status_code=status.HTTP_200_OK, session_id=None) -> Response:
    """Starts or continues a session: access token in the body, refresh token in the cookie."""
    refresh = SessionToken.for_session(user, session_id)
    response = Response(
        {"access": str(refresh.access_token), "user": UserSerializer(user).data},
        status=status_code,
    )
    set_refresh_cookie(response, str(refresh))
    return response


class RegisterView(CookieAuthView):
    throttle_classes = [RegisterThrottle]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        update_last_login(None, user)
        return session_response(user, status.HTTP_201_CREATED)


class LoginView(CookieAuthView):
    throttle_classes = [LoginAccountThrottle, LoginIPThrottle]

    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        update_last_login(None, user)
        return session_response(user)


class RefreshView(CookieAuthView):
    """Swaps the refresh cookie for a new one and returns a fresh access token."""

    throttle_classes = [SessionThrottle]

    def post(self, request):
        raw = request.COOKIES.get(settings.REFRESH_COOKIE_NAME)
        if not raw:
            # Not an error: a visitor who isn't logged in (keeps the browser console clean).
            return Response(status=status.HTTP_204_NO_CONTENT)
        try:
            token = SessionToken(raw)
        except TokenAlreadyUsed as exc:
            if end_session_if_replayed(exc.claims):
                raise self.dead_session() from exc
            # Only just used, so possibly two tabs refreshing at once. Leave the cookie alone:
            # the browser may already hold the newer one from the request that won.
            raise SessionExpired() from exc
        except TokenError as exc:
            raise self.dead_session() from exc

        user = user_for_token(token)
        if user is None:
            raise self.dead_session()

        with transaction.atomic():
            _, newly_blacklisted = token.blacklist()
            if not newly_blacklisted:  # lost a race for this single-use token
                raise SessionExpired()
            return session_response(user, session_id=token.get(SESSION_CLAIM))

    def dead_session(self) -> SessionExpired:
        """The cookie can never work again, so tell the browser to drop it."""
        self.drop_cookie = True
        return SessionExpired()

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if getattr(self, "drop_cookie", False):
            clear_refresh_cookie(response)
        return response


class LogoutView(CookieAuthView):
    """Always succeeds: ends the cookie's session, if there is one, and drops the cookie."""

    throttle_classes = [SessionThrottle]

    def post(self, request):
        raw = request.COOKIES.get(settings.REFRESH_COOKIE_NAME)
        if raw:
            try:
                SessionToken(raw).blacklist()
            except TokenAlreadyUsed as exc:
                revoke_session(exc.claims)  # a newer token from this login may still be usable
            except TokenError:
                pass  # expired or garbage: nothing left to revoke
        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_refresh_cookie(response)
        return response


class MeView(RetrieveAPIView):
    """The signed-in user. S1-3 adds PATCH and profile fields."""

    serializer_class = UserSerializer

    def get_object(self):
        return self.request.user


class ModerationSummaryView(APIView):
    """Admins only. The moderation queue (Sprint 6) will grow from here."""

    permission_classes = [IsAdmin]

    def get(self, request):
        active = User.objects.filter(is_active=True)
        return Response({"users": active.count(), "admins": active.filter(is_staff=True).count()})
