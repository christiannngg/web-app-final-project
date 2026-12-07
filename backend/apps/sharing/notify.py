"""Tells a deck's owner that an admin acted on it: a notice in the app, and an email."""

import logging

from django.conf import settings
from django.core.mail import send_mail

from .models import Notice

log = logging.getLogger(__name__)


def tell_owner(deck, kind: str, message: str, *, subject: str) -> Notice:
    notice = Notice.objects.create(user=deck.owner, kind=kind, message=message[:800], deck=deck)
    try:
        send_mail(
            subject,
            f"{message}\n\nYou can see this in the app: {settings.FRONTEND_URL}/decks/{deck.pk}\n",
            settings.DEFAULT_FROM_EMAIL,
            [deck.owner.email],
        )
    except Exception:  # an email problem must never undo a moderation decision
        log.exception("Could not email deck owner %s", deck.owner_id)
    return notice
