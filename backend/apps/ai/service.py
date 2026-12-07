"""Quota, calling the provider, and refusing anything that isn't exactly the shape we asked for."""

import json
import logging

from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.core.text import clean_line, clean_multiline
from apps.decks.serializers import CardSerializer
from apps.study.clock import user_zone

from .errors import (
    AiBadOutput,
    AiQuotaExceeded,
    AiTimeout,
    AiUnavailable,
    ProviderBadOutput,
    ProviderDown,
    ProviderTimeout,
)
from .models import AiUsage
from .provider import configured, get_provider

log = logging.getLogger(__name__)


def today_for(user, now=None):
    return (now or timezone.now()).astimezone(user_zone(user)).date()


def used_today(user, now=None) -> int:
    row = AiUsage.objects.filter(user=user, day=today_for(user, now)).first()
    return row.used if row else 0


def remaining(user, now=None) -> int:
    return max(0, settings.AI_DAILY_QUOTA_PER_USER - used_today(user, now))


def reserve(user, now=None):
    """Takes one generation from today's allowance, or raises. One UPDATE decides it, so two
    requests at the same moment can't both slip under the limit."""
    day = today_for(user, now)
    with transaction.atomic():
        row, _ = AiUsage.objects.get_or_create(user=user, day=day)
        taken = AiUsage.objects.filter(pk=row.pk, used__lt=settings.AI_DAILY_QUOTA_PER_USER).update(
            used=F("used") + 1
        )
    if not taken:
        raise AiQuotaExceeded
    return row.pk


def refund(usage_id):
    AiUsage.objects.filter(pk=usage_id, used__gt=0).update(used=F("used") - 1)


def parse_cards(raw: str, count: int) -> list[dict]:
    """The model's answer as clean cards. Anything that isn't the exact shape is thrown away, and
    if nothing usable is left the whole answer is refused."""
    try:
        data = json.loads(raw)
    except (TypeError, ValueError) as exc:
        raise ProviderBadOutput("not JSON") from exc
    items = data.get("cards") if isinstance(data, dict) else None
    if not isinstance(items, list):
        raise ProviderBadOutput("no cards list")

    cards, seen = [], set()
    for item in items:
        if not isinstance(item, dict):
            continue
        front, back, hint = item.get("front"), item.get("back"), item.get("hint", "")
        if not (isinstance(front, str) and isinstance(back, str) and isinstance(hint, str)):
            continue
        # Invisible and control characters (NUL, direction overrides) are stripped first, so one
        # stray character doesn't cost a whole card.
        card = CardSerializer(
            data={
                "front": clean_multiline(front),
                "back": clean_multiline(back),
                "hint": clean_line(hint),
            }
        )
        if not card.is_valid():  # blank, or longer than a card allows
            continue
        clean = {k: card.validated_data[k] for k in ("front", "back", "hint")}
        key = clean["front"].lower()
        if key in seen:
            continue
        seen.add(key)
        cards.append(clean)
        if len(cards) == count:
            break
    if not cards:
        raise ProviderBadOutput("no usable cards")
    return cards


def generate_cards(user, notes: str, count: int) -> list[dict]:
    if not configured():
        raise AiUnavailable("Card suggestions aren't set up on this server yet.")
    usage_id = reserve(user)
    try:
        raw = get_provider().generate(notes, count)
        return parse_cards(raw, count)
    except ProviderTimeout as exc:
        refund(usage_id)
        raise AiTimeout from exc
    except ProviderDown as exc:
        refund(usage_id)
        raise AiUnavailable from exc
    except ProviderBadOutput as exc:
        refund(usage_id)
        log.info("AI output refused: %s", exc)  # the reason only, never the notes or the answer
        raise AiBadOutput from exc
    except BaseException:
        refund(usage_id)
        raise


def validate_notes(value: str) -> str:
    value = clean_multiline(value)
    limit = settings.AI_MAX_INPUT_CHARS
    if len(value) > limit:
        raise ValidationError(
            f"Notes can be up to {limit:,} characters. Yours are {len(value):,}. "
            "Paste a section at a time."
        )
    if len(value) < settings.AI_MIN_INPUT_CHARS:
        raise ValidationError("Paste a few more sentences of notes first.")
    return value
