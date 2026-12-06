import re
from functools import cache
from zoneinfo import available_timezones

from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers

from .exceptions import InvalidCredentials
from .models import (
    DAILY_GOAL_MAX,
    DAILY_GOAL_MIN,
    DISPLAY_NAME_MAX_LENGTH,
    Profile,
    User,
    normalize_email,
    profile_for,
)

# Upper bound so nobody can make the server hash a multi-megabyte "password".
PASSWORD_MAX_LENGTH = 128
EMAIL_TAKEN = "An account with this email already exists."


class PasswordField(serializers.CharField):
    def __init__(self, **kwargs):
        kwargs.setdefault("max_length", PASSWORD_MAX_LENGTH)
        # Spaces are legitimate password characters, so never trim them.
        super().__init__(write_only=True, trim_whitespace=False, **kwargs)


@cache
def _timezones() -> frozenset[str]:
    return frozenset(available_timezones())


def valid_timezone(name: str) -> bool:
    return name in _timezones()


class UserSerializer(serializers.ModelSerializer):
    """What the API reveals about the signed-in user. Explicit allowlist, never "__all__"."""

    display_name = serializers.SerializerMethodField()
    timezone = serializers.SerializerMethodField()
    daily_goal = serializers.SerializerMethodField()
    reminder_enabled = serializers.SerializerMethodField()
    reminder_hour = serializers.SerializerMethodField()
    avatar_url = serializers.SerializerMethodField()
    avatar_alt = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "is_staff",
            "display_name",
            "timezone",
            "daily_goal",
            "reminder_enabled",
            "reminder_hour",
            "avatar_url",
            "avatar_alt",
        )
        read_only_fields = fields

    def get_display_name(self, user) -> str:
        return profile_for(user).display_name

    def get_timezone(self, user) -> str:
        return profile_for(user).timezone

    def get_daily_goal(self, user) -> int:
        return profile_for(user).daily_goal

    def get_reminder_enabled(self, user) -> bool:
        return profile_for(user).reminder_enabled

    def get_reminder_hour(self, user) -> int:
        return profile_for(user).reminder_hour

    def get_avatar_url(self, user) -> str | None:
        profile = profile_for(user)
        if not profile.has_avatar:
            return None
        # The number changes with each upload, so browsers never show a stale picture.
        return f"/api/me/avatar/?v={int(profile.avatar_updated_at.timestamp())}"

    def get_avatar_alt(self, user) -> str:
        profile = profile_for(user)
        return f"Profile picture of {profile.display_name or user.email.split('@')[0]}"


class ProfileUpdateSerializer(serializers.ModelSerializer):
    """The settings a person can change about themselves. Email and role are not among them."""

    display_name = serializers.CharField(
        max_length=DISPLAY_NAME_MAX_LENGTH, allow_blank=True, required=False
    )
    daily_goal = serializers.IntegerField(
        min_value=DAILY_GOAL_MIN, max_value=DAILY_GOAL_MAX, required=False
    )

    reminder_enabled = serializers.BooleanField(required=False)
    reminder_hour = serializers.IntegerField(min_value=0, max_value=23, required=False)

    class Meta:
        model = Profile
        fields = (
            "display_name",
            "timezone",
            "daily_goal",
            "reminder_enabled",
            "reminder_hour",
        )

    def validate_display_name(self, value):
        value = " ".join(value.split())  # trims and collapses runs of whitespace
        if re.search(r"[\x00-\x1f\x7f]", value):
            raise serializers.ValidationError("Use letters, numbers and punctuation only.")
        return value

    def validate_timezone(self, value):
        if not valid_timezone(value):
            raise serializers.ValidationError("Choose a timezone from the list.")
        return value


class ChangePasswordSerializer(serializers.Serializer):
    current_password = PasswordField()
    new_password = PasswordField()

    def validate_current_password(self, value):
        if not self.context["user"].check_password(value):
            raise serializers.ValidationError("That isn't your current password.")
        return value

    def validate(self, attrs):
        user = self.context["user"]
        if attrs["new_password"] == attrs["current_password"]:
            raise serializers.ValidationError(
                {"new_password": ["Choose a password different from your current one."]}
            )
        try:
            validate_password(attrs["new_password"], user=user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)}) from exc
        return attrs


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = PasswordField()
    # The browser's guess at the person's timezone. Never worth refusing a sign-up over.
    timezone = serializers.CharField(max_length=64, required=False, write_only=True)

    def validate_timezone(self, value):
        return value if valid_timezone(value) else "UTC"

    def validate_email(self, value):
        value = normalize_email(value)
        if User.objects.filter(email=value).exists():
            raise serializers.ValidationError(EMAIL_TAKEN)
        return value

    def validate(self, attrs):
        # Passing an unsaved user lets the validators reject passwords that resemble the email.
        try:
            validate_password(attrs["password"], user=User(email=attrs["email"]))
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return attrs

    def create(self, validated_data):
        try:
            with transaction.atomic():
                timezone = validated_data.pop("timezone", "UTC")
                user = User.objects.create_user(**validated_data)
                Profile.objects.create(user=user, timezone=timezone)
                return user
        except IntegrityError as exc:  # two sign-ups for the same email at the same moment
            raise serializers.ValidationError({"email": [EMAIL_TAKEN]}) from exc


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = PasswordField()

    def validate(self, attrs):
        user = authenticate(
            self.context.get("request"),
            username=normalize_email(attrs["email"]),
            password=attrs["password"],
        )
        if user is None:
            # Same answer for unknown email, wrong password and disabled account.
            raise InvalidCredentials()
        attrs["user"] = user
        return attrs
