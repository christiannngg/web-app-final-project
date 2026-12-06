"""Decks, their cards, and the folders and tags that organise them.

What is removed along with what (cascade rules):
- Deleting an account deletes its decks, folders and tags.
- Deleting a deck deletes its cards. A tag left on no deck is deleted too (`prune_tags`).
- Deleting a folder deletes nothing else: its decks become "Unfiled" (`folder` is set to NULL).
- Removing a tag from a deck, or deleting a deck, never touches other people's tags: every folder
  and tag belongs to one person, and two people may use the same names.
"""

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower

TITLE_MAX_LENGTH = 100
DESCRIPTION_MAX_LENGTH = 500
# There is no paging until search arrives (Sprint 3), so lists need an upper bound.
MAX_DECKS_PER_USER = 200
MAX_CARDS_PER_DECK = 500
MAX_FOLDERS_PER_USER = 50
MAX_TAGS_PER_DECK = 10
FOLDER_NAME_MAX_LENGTH = 50
TAG_NAME_MAX_LENGTH = 30

SIDE_MAX_LENGTH = 1000  # the front or the back of a card
HINT_MAX_LENGTH = 200


class Folder(models.Model):
    """A flat folder (no subfolders). A deck is in at most one."""

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="folders"
    )
    name = models.CharField(max_length=FOLDER_NAME_MAX_LENGTH)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = [Lower("name"), "id"]
        constraints = [
            models.UniqueConstraint("owner", Lower("name"), name="decks_folder_owner_name_ci"),
        ]

    def __str__(self):
        return self.name


class Tag(models.Model):
    """A short label. Created by typing it on a deck, deleted when no deck uses it."""

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="tags"
    )
    name = models.CharField(max_length=TAG_NAME_MAX_LENGTH)

    class Meta:
        ordering = [Lower("name"), "id"]
        constraints = [
            models.UniqueConstraint("owner", Lower("name"), name="decks_tag_owner_name_ci"),
        ]

    def __str__(self):
        return self.name


def prune_tags(owner) -> None:
    """Deletes the person's tags that no deck uses any more."""
    Tag.objects.filter(owner=owner, decks__isnull=True).delete()


class Deck(models.Model):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="decks"
    )
    title = models.CharField(max_length=TITLE_MAX_LENGTH)
    description = models.CharField(max_length=DESCRIPTION_MAX_LENGTH, blank=True)
    folder = models.ForeignKey(
        Folder, null=True, blank=True, on_delete=models.SET_NULL, related_name="decks"
    )
    tags = models.ManyToManyField(Tag, blank=True, related_name="decks")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at", "-id"]
        constraints = [
            models.UniqueConstraint("owner", Lower("title"), name="decks_deck_owner_title_ci"),
        ]

    def __str__(self):
        return self.title


class Card(models.Model):
    deck = models.ForeignKey(Deck, on_delete=models.CASCADE, related_name="cards")
    front = models.CharField(max_length=SIDE_MAX_LENGTH)
    back = models.CharField(max_length=SIDE_MAX_LENGTH)
    hint = models.CharField(max_length=HINT_MAX_LENGTH, blank=True)
    # Place in the deck, lowest first. Deleting leaves gaps, which don't matter.
    position = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["position", "id"]
        indexes = [models.Index(fields=["deck", "position"], name="decks_card_deck_position")]

    def __str__(self):
        return self.front[:50]
