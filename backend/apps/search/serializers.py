from rest_framework import serializers

from apps.core.text import clean_line
from apps.decks.models import TAG_NAME_MAX_LENGTH

MAX_QUERY_LENGTH = 100
MAX_WORDS = 8
DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 50

QUERY_TOO_LONG = f"Search for up to {MAX_QUERY_LENGTH} characters."
TOO_MANY_WORDS = f"Search for up to {MAX_WORDS} words at a time."
BAD_FOLDER = "Choose a folder, or 'none' for decks that are not in one."
BAD_DUE = "Choose due, new or later."
BAD_PAGE_SIZE = f"Ask for between 1 and {MAX_PAGE_SIZE} results per page."

DUE_CHOICES = ("due", "new", "later")


class SearchParamsSerializer(serializers.Serializer):
    """The query string shared by both searches. Everything is optional."""

    q = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=MAX_QUERY_LENGTH,
        error_messages={"max_length": QUERY_TOO_LONG},
    )
    tag = serializers.CharField(required=False, allow_blank=True, max_length=TAG_NAME_MAX_LENGTH)
    folder = serializers.CharField(required=False, allow_blank=True)
    due = serializers.ChoiceField(
        required=False,
        allow_blank=True,
        choices=DUE_CHOICES,
        error_messages={"invalid_choice": BAD_DUE},
    )
    deck = serializers.IntegerField(required=False, min_value=1)  # cards only
    page = serializers.IntegerField(required=False, min_value=1)
    page_size = serializers.IntegerField(
        required=False,
        min_value=1,
        max_value=MAX_PAGE_SIZE,
        error_messages={
            "min_value": BAD_PAGE_SIZE,
            "max_value": BAD_PAGE_SIZE,
            "invalid": BAD_PAGE_SIZE,
        },
    )

    def validate_q(self, value):
        # Tidied like anything else people type: control characters out, spaces collapsed.
        value = clean_line(value)
        if len(value.split()) > MAX_WORDS:
            raise serializers.ValidationError(TOO_MANY_WORDS)
        return value

    def validate_tag(self, value):
        return clean_line(value)

    def validate_folder(self, value):
        if value in ("", "none"):
            return value
        if not (value.isascii() and value.isdigit() and len(value) <= 18):
            raise serializers.ValidationError(BAD_FOLDER)
        return value


class CardHitSerializer(serializers.Serializer):
    """A card found by a search, with the deck it is in and where it stands in the schedule."""

    id = serializers.IntegerField()
    deck = serializers.IntegerField(source="deck_id")
    deck_title = serializers.CharField(source="deck.title")
    front = serializers.CharField()
    back = serializers.CharField()
    hint = serializers.CharField()
    status = serializers.SerializerMethodField()
    due_at = serializers.DateTimeField(source="state_due_at", allow_null=True)

    def get_status(self, card) -> str:
        due_at = card.state_due_at
        if due_at is None:
            return "new"
        return "due" if due_at < self.context["day_end"] else "later"
