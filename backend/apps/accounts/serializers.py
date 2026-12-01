from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from rest_framework import serializers

from .exceptions import InvalidCredentials
from .models import User, normalize_email

# Upper bound so nobody can make the server hash a multi-megabyte "password".
PASSWORD_MAX_LENGTH = 128
EMAIL_TAKEN = "An account with this email already exists."


class PasswordField(serializers.CharField):
    def __init__(self, **kwargs):
        kwargs.setdefault("max_length", PASSWORD_MAX_LENGTH)
        # Spaces are legitimate password characters, so never trim them.
        super().__init__(write_only=True, trim_whitespace=False, **kwargs)


class UserSerializer(serializers.ModelSerializer):
    """What the API reveals about the signed-in user. Explicit allowlist, never "__all__"."""

    class Meta:
        model = User
        fields = ("id", "email", "is_staff")
        read_only_fields = fields


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = PasswordField()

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
                return User.objects.create_user(**validated_data)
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
