"""Decks, their cards and, from the next story, folders and tags.

What is removed along with what:
- Deleting an account deletes its decks.
- Deleting a deck deletes its cards.
"""

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower

TITLE_MAX_LENGTH = 100
DESCRIPTION_MAX_LENGTH = 500
# There is no paging until search arrives (Sprint 3), so lists need an upper bound.
MAX_DECKS_PER_USER = 200
MAX_CARDS_PER_DECK = 500

SIDE_MAX_LENGTH = 1000  # the front or the back of a card
HINT_MAX_LENGTH = 200


class Deck(models.Model):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="decks"
    )
    title = models.CharField(max_length=TITLE_MAX_LENGTH)
    description = models.CharField(max_length=DESCRIPTION_MAX_LENGTH, blank=True)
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
