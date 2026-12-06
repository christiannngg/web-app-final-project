from django.db import IntegrityError, transaction
from rest_framework import serializers

from apps.core.text import clean_line, clean_multiline

from .models import (
    DESCRIPTION_MAX_LENGTH,
    HINT_MAX_LENGTH,
    MAX_CARDS_PER_DECK,
    MAX_DECKS_PER_USER,
    SIDE_MAX_LENGTH,
    TITLE_MAX_LENGTH,
    Card,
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

    card_count = serializers.SerializerMethodField()

    class Meta:
        model = Deck
        fields = ("id", "title", "description", "card_count", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")

    def get_card_count(self, deck) -> int:
        # The viewset counts in the same query as the decks; a just-created deck has none.
        return getattr(deck, "card_count", 0)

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


TOO_MANY_CARDS = f"A deck can hold up to {MAX_CARDS_PER_DECK} cards."
ORDER_MISMATCH = "These aren't the cards in this deck. Reload the page and try again."
FRONT_REQUIRED = "Write the front of the card."
BACK_REQUIRED = "Write the back of the card."


def side_field(missing: str) -> serializers.CharField:
    return serializers.CharField(
        max_length=SIDE_MAX_LENGTH,
        error_messages={"required": missing, "blank": missing, "null": missing},
    )


class CardSerializer(serializers.ModelSerializer):
    """The deck comes from the address and the position from the server, never from the body."""

    front = side_field(FRONT_REQUIRED)
    back = side_field(BACK_REQUIRED)
    hint = serializers.CharField(max_length=HINT_MAX_LENGTH, allow_blank=True, required=False)

    class Meta:
        model = Card
        fields = ("id", "front", "back", "hint", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_front(self, value):
        value = clean_multiline(value)
        if not value:
            raise serializers.ValidationError(FRONT_REQUIRED)
        return value

    def validate_back(self, value):
        value = clean_multiline(value)
        if not value:
            raise serializers.ValidationError(BACK_REQUIRED)
        return value

    def validate_hint(self, value):
        return clean_line(value)


class BulkCardsSerializer(serializers.Serializer):
    """Many cards at once: all of them are saved, or none."""

    cards = serializers.ListField(allow_empty=False, max_length=MAX_CARDS_PER_DECK)

    def validate_cards(self, rows):
        valid, problems = [], []
        for number, row in enumerate(rows, start=1):
            card = CardSerializer(data=row)
            if card.is_valid():
                valid.append(card.validated_data)
            else:
                messages = (str(m) for errors in card.errors.values() for m in errors)
                problems.append(f"Card {number}: {' '.join(messages)}")
        if problems:
            raise serializers.ValidationError(problems)
        return valid


class CardOrderSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.IntegerField(), max_length=MAX_CARDS_PER_DECK)
