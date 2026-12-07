"""Reports about public decks, and notices to the people whose decks were acted on."""

from django.conf import settings
from django.db import models

DETAILS_MAX_LENGTH = 500
NOTE_MAX_LENGTH = 500


class Reason(models.TextChoices):
    SPAM = "spam", "Spam or advertising"
    INAPPROPRIATE = "inappropriate", "Offensive or inappropriate"
    COPYRIGHT = "copyright", "Copied from someone else"
    WRONG = "wrong", "Wrong or misleading"
    OTHER = "other", "Something else"


class Status(models.TextChoices):
    OPEN = "open", "Open"
    DISMISSED = "dismissed", "Dismissed"
    ACTIONED = "actioned", "Deck unpublished"


class Report(models.Model):
    """One person's report of one public deck.

    Deleting the deck deletes its reports (there is nothing left to moderate). Deleting the
    reporter's account deletes their reports.
    """

    deck = models.ForeignKey("decks.Deck", on_delete=models.CASCADE, related_name="reports")
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reports_made"
    )
    reason = models.CharField(max_length=20, choices=Reason.choices)
    details = models.CharField(max_length=DETAILS_MAX_LENGTH, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reports_resolved",
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolution_note = models.CharField(max_length=NOTE_MAX_LENGTH, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            # Reporting the same deck twice while the first report is still open changes nothing.
            models.UniqueConstraint(
                "deck",
                "reporter",
                condition=models.Q(status="open"),
                name="sharing_report_one_open_per_reporter",
            ),
        ]
        indexes = [models.Index(fields=["status", "-created_at"], name="sharing_report_queue")]

    def __str__(self):
        return f"{self.get_reason_display()} on deck {self.deck_id}"


class Notice(models.Model):
    """A message for one person, shown in the app until they dismiss it."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notices"
    )
    kind = models.CharField(max_length=30)
    message = models.CharField(max_length=800)
    deck = models.ForeignKey(
        "decks.Deck", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    dismissed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"{self.kind} for user {self.user_id}"
