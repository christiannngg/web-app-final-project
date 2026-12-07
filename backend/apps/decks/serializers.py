from django.db import IntegrityError, transaction
from rest_framework import serializers

from apps.core.text import clean_line, clean_multiline

from .models import (
    DESCRIPTION_MAX_LENGTH,
    FOLDER_NAME_MAX_LENGTH,
    HINT_MAX_LENGTH,
    MAX_CARDS_PER_DECK,
    MAX_DECKS_PER_USER,
    MAX_FOLDERS_PER_USER,
    MAX_TAGS_PER_DECK,
    SIDE_MAX_LENGTH,
    TAG_NAME_MAX_LENGTH,
    TITLE_MAX_LENGTH,
    Card,
    Deck,
    Folder,
    Tag,
    prune_tags,
)

TITLE_TAKEN = "You already have a deck with this title."
TITLE_REQUIRED = "Give your deck a title."
TOO_MANY_DECKS = f"You can have up to {MAX_DECKS_PER_USER} decks. Delete one to make room."


FOLDER_NAME_REQUIRED = "Give your folder a name."
FOLDER_TAKEN = "You already have a folder with this name."
TOO_MANY_FOLDERS = f"You can have up to {MAX_FOLDERS_PER_USER} folders. Delete one to make room."
FOLDER_MISSING = "That folder doesn't exist."
TOO_MANY_TAGS = f"A deck can have up to {MAX_TAGS_PER_DECK} tags."


class OwnFolderField(serializers.PrimaryKeyRelatedField):
    """A folder id, accepted only for the caller's own folders (anyone else's looks missing)."""

    def get_queryset(self):
        return Folder.objects.filter(owner=self.context["request"].user)


class TagNamesField(serializers.ListField):
    """A deck's tags as a list of names, in alphabetical order."""

    def get_attribute(self, instance):
        # `all()` uses the prefetched tags; sorting here keeps that to one query for a whole list.
        return sorted((tag.name for tag in instance.tags.all()), key=str.lower)


class DeckSerializer(serializers.ModelSerializer):
    """Explicit allowlist. The owner is always the caller, so it is neither read nor written."""

    title = serializers.CharField(
        max_length=TITLE_MAX_LENGTH,
        error_messages={"required": TITLE_REQUIRED, "blank": TITLE_REQUIRED},
    )
    description = serializers.CharField(
        max_length=DESCRIPTION_MAX_LENGTH, allow_blank=True, required=False
    )

    folder = OwnFolderField(
        allow_null=True,
        required=False,
        error_messages={
            "does_not_exist": FOLDER_MISSING,
            "incorrect_type": FOLDER_MISSING,
            "null": FOLDER_MISSING,
        },
    )
    tags = TagNamesField(
        child=serializers.CharField(max_length=TAG_NAME_MAX_LENGTH, allow_blank=True),
        required=False,
    )
    card_count = serializers.SerializerMethodField()

    class Meta:
        model = Deck
        fields = (
            "id",
            "title",
            "description",
            "folder",
            "tags",
            "card_count",
            "is_public",
            "share_slug",
            "sharing_locked",
            "sharing_note",
            "attribution",
            "created_at",
            "updated_at",
        )
        # Sharing changes only through the share endpoints, never by editing the deck.
        read_only_fields = (
            "id",
            "is_public",
            "share_slug",
            "sharing_locked",
            "sharing_note",
            "attribution",
            "created_at",
            "updated_at",
        )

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

    def validate_tags(self, names):
        """One-line names, empty ones dropped, case-insensitive repeats merged."""
        seen: dict[str, str] = {}
        for name in names:
            name = clean_line(name)
            if name:
                seen.setdefault(name.lower(), name)
        if len(seen) > MAX_TAGS_PER_DECK:
            raise serializers.ValidationError(TOO_MANY_TAGS)
        return list(seen.values())

    def validate(self, attrs):
        user = self.context["request"].user
        if self.instance is None and user.decks.count() >= MAX_DECKS_PER_USER:
            raise serializers.ValidationError({"non_field_errors": [TOO_MANY_DECKS]})
        return attrs

    def create(self, validated_data):
        return self._save(super().create, validated_data)

    def update(self, instance, validated_data):
        return self._save(super().update, instance, validated_data)

    def _save(self, save, *args):
        """Saves the deck and its tags together, or neither."""
        validated = args[-1]
        names = validated.pop("tags", None)
        try:
            with transaction.atomic():
                deck = save(*args)
                if names is not None:
                    owner = self.context["request"].user
                    deck.tags.set([tag_named(owner, name) for name in names])
                    prune_tags(owner)
                return deck
        except IntegrityError as exc:  # the same title saved twice at the same moment
            raise serializers.ValidationError({"title": [TITLE_TAKEN]}) from exc


def tag_named(owner, name: str) -> Tag:
    """The person's tag with this name (any capitalisation), created if there isn't one."""
    tag = Tag.objects.filter(owner=owner, name__iexact=name).first()
    if tag:
        return tag
    try:
        with transaction.atomic():
            return Tag.objects.create(owner=owner, name=name)
    except IntegrityError:  # created a moment ago by a request that ran at the same time
        return Tag.objects.get(owner=owner, name__iexact=name)


class FolderSerializer(serializers.ModelSerializer):
    name = serializers.CharField(
        max_length=FOLDER_NAME_MAX_LENGTH,
        error_messages={"required": FOLDER_NAME_REQUIRED, "blank": FOLDER_NAME_REQUIRED},
    )
    deck_count = serializers.SerializerMethodField()

    class Meta:
        model = Folder
        fields = ("id", "name", "deck_count", "created_at")
        read_only_fields = ("id", "created_at")

    def get_deck_count(self, folder) -> int:
        return getattr(folder, "deck_count", 0)

    def validate_name(self, value):
        value = clean_line(value)
        if not value:
            raise serializers.ValidationError(FOLDER_NAME_REQUIRED)
        others = Folder.objects.filter(owner=self.context["request"].user, name__iexact=value)
        if self.instance:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError(FOLDER_TAKEN)
        return value

    def validate(self, attrs):
        user = self.context["request"].user
        if self.instance is None and user.folders.count() >= MAX_FOLDERS_PER_USER:
            raise serializers.ValidationError({"non_field_errors": [TOO_MANY_FOLDERS]})
        return attrs

    def create(self, validated_data):
        return self._save(super().create, validated_data)

    def update(self, instance, validated_data):
        return self._save(super().update, instance, validated_data)

    def _save(self, save, *args):
        try:
            with transaction.atomic():
                return save(*args)
        except IntegrityError as exc:
            raise serializers.ValidationError({"name": [FOLDER_TAKEN]}) from exc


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
