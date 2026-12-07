from rest_framework import serializers

from apps.core.text import clean_multiline
from apps.decks.models import Card, Deck

from .models import DETAILS_MAX_LENGTH, NOTE_MAX_LENGTH, Reason, Report


class PublicCardSerializer(serializers.ModelSerializer):
    """What a visitor may see of a card. An allowlist: new model fields stay private."""

    class Meta:
        model = Card
        fields = ("front", "back", "hint")


class ReportCreateSerializer(serializers.Serializer):
    reason = serializers.ChoiceField(
        choices=Reason.choices,
        error_messages={
            "required": "Choose a reason.",
            "invalid_choice": "Choose one of the reasons listed.",
        },
    )
    details = serializers.CharField(
        max_length=DETAILS_MAX_LENGTH, allow_blank=True, required=False, default=""
    )

    def validate_details(self, value):
        return clean_multiline(value)


class NoteSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=NOTE_MAX_LENGTH, allow_blank=True, required=False)

    def validate_note(self, value):
        return clean_multiline(value)


class RequiredNoteSerializer(NoteSerializer):
    """Unpublishing needs a reason the owner can read."""

    note = serializers.CharField(
        max_length=NOTE_MAX_LENGTH,
        error_messages={
            "required": "Write a note for the deck's owner.",
            "blank": "Write a note for the deck's owner.",
        },
    )

    def validate_note(self, value):
        value = clean_multiline(value)
        if not value:
            raise serializers.ValidationError("Write a note for the deck's owner.")
        return value


def report_row(report: Report) -> dict:
    deck = report.deck
    return {
        "id": report.pk,
        "reason": report.reason,
        "reason_label": report.get_reason_display(),
        "details": report.details,
        "status": report.status,
        "created_at": report.created_at,
        "reporter": report.reporter.email,
        "resolved_at": report.resolved_at,
        "resolved_by": report.resolved_by.email if report.resolved_by else None,
        "resolution_note": report.resolution_note,
        "deck": {
            "id": deck.pk,
            "title": deck.title,
            "owner": deck.owner.email,
            "is_public": deck.is_public,
            "sharing_locked": deck.sharing_locked,
            "card_count": getattr(deck, "card_count", None),
        },
    }


__all__ = ["Deck"]
