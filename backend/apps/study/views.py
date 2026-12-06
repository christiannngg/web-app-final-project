from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import profile_for
from apps.core.permissions import IsOwner
from apps.decks.models import Card, Deck

from . import sm2
from .clock import day_bounds, user_zone
from .models import CardState, ReviewLog
from .queue import NEW_CARDS_PER_DAY, deck_counts, new_cards_left_today, study_queue
from .reminders import user_for_token
from .serializers import DueParamsSerializer, ReviewSerializer, StatsParamsSerializer
from .stats import build_stats
from .throttles import ReviewThrottle, UnsubscribeThrottle

CLIENT_ID_REUSED = "That answer id was already used for a different card or rating."
TRY_AGAIN = "Another answer for this card was saving at the same time. Please try again."


def card_payload(card: Card, *, is_new: bool, due_at) -> dict:
    return {
        "id": card.pk,
        "deck": card.deck_id,
        "deck_title": card.deck.title,
        "front": card.front,
        "back": card.back,
        "hint": card.hint,
        "is_new": is_new,
        "due_at": due_at,
    }


class DueView(APIView):
    """The cards to study now. Only the caller's own cards are ever included."""

    permission_classes = [IsOwner]

    def get(self, request):
        params = DueParamsSerializer(data=request.query_params)
        params.is_valid(raise_exception=True)
        deck = None
        if "deck" in params.validated_data:
            deck = get_object_or_404(
                Deck.objects.filter(owner=request.user), pk=params.validated_data["deck"]
            )

        queue = study_queue(
            request.user, timezone.now(), deck=deck, limit=params.validated_data["limit"]
        )
        cards = [
            card_payload(state.card, is_new=False, due_at=state.due_at) for state in queue.reviews
        ] + [card_payload(card, is_new=True, due_at=None) for card in queue.new]
        return Response(
            {
                "cards": cards,
                "counts": {
                    "due": queue.due_count,
                    "new": queue.new_count,
                    "total_cards": queue.total_cards,
                    "new_introduced_today": queue.new_introduced_today,
                    "new_per_day": NEW_CARDS_PER_DAY,
                },
                "next_due_at": queue.next_due_at,
                "timezone": queue.timezone,
            }
        )


class SummaryView(APIView):
    """How much there is to study, in total and per deck (for the buttons on the deck list)."""

    permission_classes = [IsOwner]

    def get(self, request):
        now = timezone.now()
        per_deck = deck_counts(request.user, now)

        start, end = day_bounds(now, user_zone(request.user))
        _, allowed = new_cards_left_today(request.user, start, end)
        return Response(
            {
                "due": sum(c["due"] for c in per_deck.values()),
                "new": min(sum(c["new"] for c in per_deck.values()), allowed),
                "decks": [{"deck": pk, **counts} for pk, counts in sorted(per_deck.items())],
            }
        )


class StatsView(APIView):
    """Streaks, accuracy and the other numbers behind the progress dashboard. Own reviews only."""

    permission_classes = [IsOwner]

    def get(self, request):
        params = StatsParamsSerializer(data=request.query_params)
        params.is_valid(raise_exception=True)
        return Response(build_stats(request.user, timezone.now(), params.validated_data["days"]))


def result_payload(log: ReviewLog, *, replayed: bool) -> dict:
    return {
        "card": log.card_id,
        "quality": log.quality,
        "ease": log.ease_after,
        "interval_days": log.interval_after,
        "repetitions": log.repetitions_after,
        "due_at": log.due_at,
        "replayed": replayed,
    }


class ReviewView(APIView):
    """Records one answer and moves the card's schedule (SM-2)."""

    permission_classes = [IsOwner]
    throttle_classes = [ReviewThrottle]

    def post(self, request):
        data = ReviewSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        card_id = data.validated_data["card"]
        quality = data.validated_data["quality"]
        client_id = data.validated_data["client_id"]

        # A retry of an answer the server already saved: say what happened, change nothing.
        for _ in range(2):
            replay = self.saved_answer(request.user, client_id, card_id, quality)
            if replay:
                return Response(result_payload(replay, replayed=True))
            try:
                with transaction.atomic():
                    log = self.record(request.user, card_id, quality, client_id)
            except IntegrityError:
                continue  # the same answer, or the same card, was being saved at this moment
            return Response(result_payload(log, replayed=False), status=status.HTTP_201_CREATED)
        raise ValidationError({"non_field_errors": [TRY_AGAIN]})

    @staticmethod
    def saved_answer(user, client_id, card_id, quality) -> ReviewLog | None:
        log = ReviewLog.objects.filter(user=user, client_id=client_id).first()
        if log is None:
            return None
        if log.card_id != card_id or log.quality != quality:
            raise ValidationError({"client_id": [CLIENT_ID_REUSED]})
        return log

    @staticmethod
    def record(user, card_id, quality, client_id) -> ReviewLog:
        # Someone else's card is a 404, exactly like one that doesn't exist.
        card = get_object_or_404(Card.objects.filter(deck__owner=user), pk=card_id)
        now = timezone.now()
        state = CardState.objects.select_for_update().filter(user=user, card=card).first()
        was_new = state is None
        before = sm2.NEW if was_new else state.schedule
        after = sm2.review(before, quality)
        due_at = sm2.next_due(now, after.interval_days, user_zone(user))

        if was_new:
            state = CardState(user=user, card=card)
        state.ease = after.ease
        state.interval_days = after.interval_days
        state.repetitions = after.repetitions
        state.due_at = due_at
        state.last_reviewed_at = now
        state.save()

        return ReviewLog.objects.create(
            user=user,
            card=card,
            client_id=client_id,
            quality=quality,
            was_new=was_new,
            interval_before=before.interval_days,
            ease_after=after.ease,
            interval_after=after.interval_days,
            repetitions_after=after.repetitions,
            due_at=due_at,
            reviewed_at=now,
        )


BAD_LINK = "This unsubscribe link is not valid. Turn reminders off in your account settings."


class UnsubscribeView(APIView):
    """Turns a person's reminders off from the link in an email. No login: the signed token in the
    link is the proof. It changes only that one setting, and doing it twice does no harm.

    It is a POST (the page asks the person to confirm) so that mail scanners that open links
    cannot unsubscribe anyone. Mail apps' one-click unsubscribe POSTs the token in the query.
    """

    permission_classes = [AllowAny]
    authentication_classes: list = []  # a stale login must not matter here
    throttle_classes = [UnsubscribeThrottle]

    def post(self, request):
        token = request.data.get("token") if hasattr(request.data, "get") else None
        token = token or request.query_params.get("token")
        user = user_for_token(token) if isinstance(token, str) and len(token) < 500 else None
        if user is None:
            raise ValidationError({"token": [BAD_LINK]})
        profile = profile_for(user)
        if profile.reminder_enabled:
            profile.reminder_enabled = False
            profile.save(update_fields=["reminder_enabled"])
        return Response({"unsubscribed": True})
