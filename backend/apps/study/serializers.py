from rest_framework import serializers

from .queue import DEFAULT_LIMIT, MAX_LIMIT
from .stats import DEFAULT_DAYS, MAX_DAYS, MIN_DAYS

RATING_RANGE = "Choose a rating from 0 to 5."
LIMIT_RANGE = f"Ask for between 1 and {MAX_LIMIT} cards."


class DueParamsSerializer(serializers.Serializer):
    """The query string of GET /study/due/."""

    deck = serializers.IntegerField(required=False, min_value=1)
    limit = serializers.IntegerField(
        required=False,
        default=DEFAULT_LIMIT,
        min_value=1,
        max_value=MAX_LIMIT,
        error_messages={
            "min_value": LIMIT_RANGE,
            "max_value": LIMIT_RANGE,
            "invalid": LIMIT_RANGE,
        },
    )


class ReviewSerializer(serializers.Serializer):
    """One answer: which card, how well it was known, and the browser's id for this answer."""

    card = serializers.IntegerField(min_value=1)
    quality = serializers.IntegerField(
        min_value=0,
        max_value=5,
        error_messages={
            "min_value": RATING_RANGE,
            "max_value": RATING_RANGE,
            "invalid": RATING_RANGE,
            "required": RATING_RANGE,
        },
    )
    client_id = serializers.UUIDField()


DAYS_RANGE = f"Ask for between {MIN_DAYS} and {MAX_DAYS} days."


class StatsParamsSerializer(serializers.Serializer):
    """The query string of GET /study/stats/."""

    days = serializers.IntegerField(
        required=False,
        default=DEFAULT_DAYS,
        min_value=MIN_DAYS,
        max_value=MAX_DAYS,
        error_messages={"min_value": DAYS_RANGE, "max_value": DAYS_RANGE, "invalid": DAYS_RANGE},
    )
