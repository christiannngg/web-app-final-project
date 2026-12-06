"""Decks and, from the next stories, what goes in and around them.

What is removed along with what:
- Deleting an account deletes its decks.
"""

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower

TITLE_MAX_LENGTH = 100
DESCRIPTION_MAX_LENGTH = 500
# There is no paging until search arrives (Sprint 3), so the list needs an upper bound.
MAX_DECKS_PER_USER = 200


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
