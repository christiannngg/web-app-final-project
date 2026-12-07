from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.negotiation import DefaultContentNegotiation
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError

from apps.core.permissions import IsAdmin, IsOwner

from .avatars import CONTENT_TYPE, MAX_UPLOAD_BYTES, InvalidAvatar, process_avatar
from .cookies import clear_refresh_cookie, set_refresh_cookie
from .exceptions import SessionExpired
from .models import User, profile_for
from .permissions import TrustedBrowserRequest
from .serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    ProfileUpdateSerializer,
    RegisterSerializer,
    UserSerializer,
)
from .throttles import (
    LoginAccountThrottle,
    LoginIPThrottle,
    PasswordChangeThrottle,
    RegisterThrottle,
    SessionThrottle,
)
from .tokens import (
    SESSION_CLAIM,
    SessionToken,
    TokenAlreadyUsed,
    end_session_if_replayed,
    is_recent_retry,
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
        retry = False
        try:
            token = SessionToken(raw)
        except TokenAlreadyUsed as exc:
            if end_session_if_replayed(exc.claims):
                raise self.dead_session() from exc
            if not is_recent_retry(exc.claims):
                # Used a little while ago, so possibly two tabs refreshing at once. Leave the
                # cookie alone: the browser may already hold the newer one from the request
                # that won.
                raise SessionExpired() from exc
            # Used moments ago: most likely the answer was lost on its way (a reload mid-refresh).
            # The signature and expiry were already checked, so carry the session on.
            token, retry = SessionToken(raw, verify=False), True
        except TokenError as exc:
            raise self.dead_session() from exc

        user = user_for_token(token)
        if user is None:
            raise self.dead_session()

        with transaction.atomic():
            if not retry:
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


class MeView(APIView):
    """The signed-in user and their settings. Email is the login, so it can't be changed here."""

    permission_classes = [IsOwner]
    owner_field = "user"  # IsOwner checks the profile; there is only ever the caller's own

    def get(self, request):
        profile_for(request.user)
        return Response(UserSerializer(request.user).data)

    def patch(self, request):
        profile = profile_for(request.user)
        self.check_object_permissions(request, profile)
        serializer = ProfileUpdateSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(UserSerializer(request.user).data)


class AnyAccept(DefaultContentNegotiation):
    """Answer whatever the Accept header says. The picture is not JSON, so a browser asking for
    "image/*" would otherwise be refused with 406 before the view runs."""

    def select_renderer(self, request, renderers, format_suffix=None):
        return renderers[0], renderers[0].media_type


class AvatarView(APIView):
    """The caller's own picture. Only the owner can see it: other people's are not served yet."""

    content_negotiation_class = AnyAccept
    permission_classes = [IsOwner]
    owner_field = "user"
    parser_classes = [MultiPartParser]

    def get(self, request):
        profile = profile_for(request.user)
        self.check_object_permissions(request, profile)
        if not profile.has_avatar:
            return Response(status=status.HTTP_404_NOT_FOUND)
        response = HttpResponse(bytes(profile.avatar), content_type=CONTENT_TYPE)
        response["Cache-Control"] = "private, max-age=3600"  # the ?v= in the URL changes on upload
        response["X-Content-Type-Options"] = "nosniff"
        return response

    def put(self, request):
        profile = profile_for(request.user)
        self.check_object_permissions(request, profile)
        # Refuse oversized bodies before reading them. Allowance for the multipart framing.
        if int(request.META.get("CONTENT_LENGTH") or 0) > MAX_UPLOAD_BYTES + 64 * 1024:
            raise ValidationError({"avatar": ["That picture is larger than 2 MB."]})
        upload = request.data.get("avatar")
        if upload is None or not hasattr(upload, "read"):
            raise ValidationError({"avatar": ["Choose a picture to upload."]})
        try:
            picture = process_avatar(upload)
        except InvalidAvatar as exc:
            raise ValidationError({"avatar": exc.messages}) from exc
        profile.avatar = picture
        profile.avatar_updated_at = timezone.now()
        profile.save(update_fields=["avatar", "avatar_updated_at"])
        return Response(UserSerializer(request.user).data)

    def delete(self, request):
        profile = profile_for(request.user)
        self.check_object_permissions(request, profile)
        profile.avatar = None
        profile.avatar_updated_at = None
        profile.save(update_fields=["avatar", "avatar_updated_at"])
        return Response(UserSerializer(request.user).data)


class ChangePasswordView(APIView):
    """Changing the password signs every other device out and keeps this one signed in."""

    permission_classes = [IsAuthenticated, TrustedBrowserRequest]
    throttle_classes = [PasswordChangeThrottle]

    def post(self, request):
        user = request.user
        serializer = ChangePasswordSerializer(data=request.data, context={"user": user})
        serializer.is_valid(raise_exception=True)
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        # Every token made with the old password stops working (CHECK_REVOKE_TOKEN), including
        # this browser's. Start a fresh session here so the person isn't logged out of their
        # own change.
        return session_response(user)


class ModerationSummaryView(APIView):
    """Admins only. The moderation queue (Sprint 6) will grow from here."""

    permission_classes = [IsAdmin]

    def get(self, request):
        active = User.objects.filter(is_active=True)
        return Response({"users": active.count(), "admins": active.filter(is_staff=True).count()})
