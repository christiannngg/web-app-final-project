from django.conf import settings
from rest_framework import serializers

from .service import validate_notes


class GenerateSerializer(serializers.Serializer):
    notes = serializers.CharField(
        # The real limit is checked in validate_notes, with a friendlier message, but a body this
        # large is refused before any work is done.
        max_length=settings.AI_MAX_INPUT_CHARS * 4,
        error_messages={
            "required": "Paste some notes first.",
            "blank": "Paste some notes first.",
            "max_length": "That's far too much text. Paste a section at a time.",
        },
    )
    count = serializers.IntegerField(
        min_value=1,
        max_value=settings.AI_MAX_CARDS,
        required=False,
        default=10,
        error_messages={
            "min_value": "Ask for at least 1 card.",
            "max_value": f"Ask for at most {settings.AI_MAX_CARDS} cards.",
            "invalid": "Say how many cards you want, as a number.",
        },
    )

    def validate_notes(self, value):
        return validate_notes(value)
