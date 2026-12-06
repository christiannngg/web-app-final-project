from django.db import IntegrityError, transaction
from rest_framework import serializers

from apps.core.text import clean_line, clean_multiline

from .models import (
    DESCRIPTION_MAX_LENGTH,
    MAX_DECKS_PER_USER,
    TITLE_MAX_LENGTH,
    Deck,
)

TITLE_TAKEN = "You already have a deck with this title."
TITLE_REQUIRED = "Give your deck a title."
TOO_MANY_DECKS = f"You can have up to {MAX_DECKS_PER_USER} decks. Delete one to make room."


class DeckSerializer(serializers.ModelSerializer):
    """Explicit allowlist. The owner is always the caller, so it is neither read nor written."""

    title = serializers.CharField(
        max_length=TITLE_MAX_LENGTH,
        error_messages={"required": TITLE_REQUIRED, "blank": TITLE_REQUIRED},
    )
    description = serializers.CharField(
        max_length=DESCRIPTION_MAX_LENGTH, allow_blank=True, required=False
    )

    class Meta:
        model = Deck
        fields = ("id", "title", "description", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_title(self, value):
        value = clean_line(value)
        if not value:
            raise serializers.ValidationError(TITLE_REQUIRED)
        others = Deck.objects.filter(owner=self.context["request"].user, title__iexact=value)
        if self.instance:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError(TITLE_TAKEN)
        return value

    def validate_description(self, value):
        return clean_multiline(value)

    def validate(self, attrs):
        user = self.context["request"].user
        if self.instance is None and user.decks.count() >= MAX_DECKS_PER_USER:
            raise serializers.ValidationError({"non_field_errors": [TOO_MANY_DECKS]})
        return attrs

    def create(self, validated_data):
        return self._save_unique(super().create, validated_data)

    def update(self, instance, validated_data):
        return self._save_unique(super().update, instance, validated_data)

    def _save_unique(self, save, *args):
        try:
            with transaction.atomic():
                return save(*args)
        except IntegrityError as exc:  # the same title saved twice at the same moment
            raise serializers.ValidationError({"title": [TITLE_TAKEN]}) from exc
