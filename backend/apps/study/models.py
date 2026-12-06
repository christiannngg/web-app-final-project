"""What a person has learned about each card, and the record of every answer they gave.

Cascade rules:
- Deleting an account deletes its card states and review logs.
- Deleting a card (or its deck) deletes the card's state, because there is nothing left to
  schedule. Its review logs stay, with `card` set to NULL, so past totals and streaks don't change.
- A card that has no state has never been reviewed: it is "new". The state is created by the first
  review.
"""

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.decks.models import Card

from .sm2 import INITIAL_EASE, Schedule


class CardState(models.Model):
    """One person's schedule for one card (the SM-2 numbers and when it is next due)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="card_states"
    )
    card = models.ForeignKey(Card, on_delete=models.CASCADE, related_name="states")
    ease = models.FloatField(default=INITIAL_EASE)
    interval_days = models.PositiveIntegerField(default=0)
    repetitions = models.PositiveIntegerField(default=0)
    # The start of a day in the person's timezone, stored in UTC (see sm2.next_due).
    due_at = models.DateTimeField()
    last_reviewed_at = models.DateTimeField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "card"], name="study_cardstate_user_card"),
        ]
        indexes = [models.Index(fields=["user", "due_at"], name="study_cardstate_user_due")]

    def __str__(self):
        return f"{self.user} / card {self.card_id}: due {self.due_at:%Y-%m-%d}"

    @property
    def schedule(self) -> Schedule:
        return Schedule(self.ease, self.interval_days, self.repetitions)


class ReviewLog(models.Model):
    """One answer. Never edited, so the dashboard (Sprint 4) can count on it."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="review_logs"
    )
    card = models.ForeignKey(Card, null=True, on_delete=models.SET_NULL, related_name="review_logs")
    # Made by the browser for each rating. Sending the same one again (a retry after a dropped
    # connection) returns the first result instead of scheduling the card twice.
    client_id = models.UUIDField(default=uuid.uuid4)
    quality = models.PositiveSmallIntegerField()  # 0 to 5, see sm2.py
    was_new = models.BooleanField(help_text="The first time this person reviewed the card.")
    interval_before = models.PositiveIntegerField()
    # The schedule this answer produced.
    ease_after = models.FloatField()
    interval_after = models.PositiveIntegerField()
    repetitions_after = models.PositiveIntegerField()
    due_at = models.DateTimeField()
    reviewed_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["user", "client_id"], name="study_reviewlog_user_client"
            ),
        ]
        indexes = [models.Index(fields=["user", "reviewed_at"], name="study_reviewlog_user_time")]

    def __str__(self):
        return f"{self.user} rated card {self.card_id} as {self.quality}"
