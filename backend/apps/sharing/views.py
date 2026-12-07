from django.db import IntegrityError, transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import profile_for
from apps.core.permissions import IsAdmin, IsOwner
from apps.decks.models import MAX_DECKS_PER_USER, Card, Deck
from apps.decks.serializers import DeckSerializer, tag_named
from apps.portability.importer import free_title

from .models import Notice, Report, Status
from .notify import tell_owner
from .serializers import (
    NoteSerializer,
    PublicCardSerializer,
    ReportCreateSerializer,
    RequiredNoteSerializer,
    report_row,
)
from .throttles import CloneThrottle, PublicDeckThrottle, ReportThrottle, ShareThrottle

ANONYMOUS_AUTHOR = "A learner"


class SharingLocked(APIException):
    status_code = status.HTTP_403_FORBIDDEN
    default_detail = "An admin unpublished this deck, so it can't be shared right now."
    default_code = "sharing_locked"


def author_name(deck: Deck) -> str:
    """The owner's display name. Never the email address."""
    return profile_for(deck.owner).display_name or ANONYMOUS_AUTHOR


def public_deck_or_404(slug: str) -> Deck:
    """A deck is reachable by its link only while it is public and not locked by an admin."""
    return get_object_or_404(
        Deck.objects.select_related("owner"), share_slug=slug, is_public=True, sharing_locked=False
    )


def no_store(response: Response) -> Response:
    # A revoked or unpublished link must stop working at once, so nothing may keep a copy.
    response["Cache-Control"] = "no-store"
    return response


# --- The owner turns sharing on and off ---------------------------------------------------------


class DeckShareView(APIView):
    """POST makes the deck public and returns it with its link; DELETE revokes the link."""

    permission_classes = [IsOwner]
    throttle_classes = [ShareThrottle]
    owner_field = "owner"

    def _deck(self, request, pk) -> Deck:
        return get_object_or_404(Deck.objects.filter(owner=request.user), pk=pk)

    def _respond(self, request, deck) -> Response:
        fresh = (
            Deck.objects.filter(pk=deck.pk)
            .prefetch_related("tags")
            .annotate(card_count=Count("cards"))
            .get()
        )
        return Response(DeckSerializer(fresh, context={"request": request}).data)

    def post(self, request, pk):
        from secrets import token_urlsafe

        with transaction.atomic():
            deck = Deck.objects.select_for_update().filter(owner=request.user, pk=pk).first()
            if deck is None:
                return Response(status=status.HTTP_404_NOT_FOUND)
            if deck.sharing_locked:
                raise SharingLocked
            if not deck.cards.exists():
                raise ValidationError(
                    {"non_field_errors": ["Add at least one card before sharing."]}
                )
            if not deck.is_public:
                deck.is_public = True
                deck.share_slug = token_urlsafe(12)
                deck.save(update_fields=["is_public", "share_slug"])
        return self._respond(request, deck)

    def delete(self, request, pk):
        deck = self._deck(request, pk)
        if deck.is_public or deck.share_slug:
            deck.is_public = False
            deck.share_slug = None
            deck.save(update_fields=["is_public", "share_slug"])
        return self._respond(request, deck)


# --- Visitors ------------------------------------------------------------------------------------


class PublicDeckView(APIView):
    """Read-only, no login. Exposes an explicit list of fields and nothing else."""

    permission_classes = [AllowAny]
    throttle_classes = [PublicDeckThrottle]

    def get(self, request, slug):
        deck = public_deck_or_404(slug)
        cards = list(Card.objects.filter(deck=deck).order_by("position", "id"))
        viewer = {"signed_in": False, "is_owner": False, "clone_id": None}
        if request.user.is_authenticated:
            clone = Deck.objects.filter(owner=request.user, cloned_from=deck).first()
            viewer = {
                "signed_in": True,
                "is_owner": deck.owner_id == request.user.pk,
                "clone_id": clone.pk if clone else None,
            }
        return no_store(
            Response(
                {
                    "title": deck.title,
                    "description": deck.description,
                    "tags": sorted((t.name for t in deck.tags.all()), key=str.lower),
                    "author": author_name(deck),
                    "card_count": len(cards),
                    "cards": PublicCardSerializer(cards, many=True).data,
                    "updated_at": deck.updated_at,
                    "viewer": viewer,
                }
            )
        )


class CloneView(APIView):
    """Copies a public deck and its cards into the caller's library. No review history."""

    throttle_classes = [CloneThrottle]

    def post(self, request, slug):
        source = public_deck_or_404(slug)
        if source.owner_id == request.user.pk:
            raise ValidationError({"non_field_errors": ["This is your own deck."]})

        existing = Deck.objects.filter(owner=request.user, cloned_from=source).first()
        if existing:
            return self._reply(request, existing, created=False)
        if request.user.decks.count() >= MAX_DECKS_PER_USER:
            raise ValidationError(
                {"non_field_errors": [f"You can have up to {MAX_DECKS_PER_USER} decks."]}
            )

        try:
            with transaction.atomic():
                copy = self._copy(request.user, source)
        except IntegrityError:  # two clicks at once: the other one won
            existing = Deck.objects.filter(owner=request.user, cloned_from=source).first()
            if existing is None:
                raise
            return self._reply(request, existing, created=False)
        return self._reply(request, copy, created=True)

    @staticmethod
    def _copy(user, source: Deck) -> Deck:
        taken = {t.lower() for t in Deck.objects.filter(owner=user).values_list("title", flat=True)}
        copy = Deck.objects.create(
            owner=user,
            title=free_title(source.title, taken),
            description=source.description,
            cloned_from=source,
            attribution=f"{source.title} by {author_name(source)}"[:200],
        )
        copy.tags.set([tag_named(user, t.name) for t in source.tags.all()])
        Card.objects.bulk_create(
            Card(deck=copy, front=c.front, back=c.back, hint=c.hint, position=n)
            for n, c in enumerate(source.cards.order_by("position", "id"), start=1)
        )
        return copy

    @staticmethod
    def _reply(request, deck, *, created):
        fresh = (
            Deck.objects.filter(pk=deck.pk)
            .prefetch_related("tags")
            .annotate(card_count=Count("cards"))
            .get()
        )
        data = DeckSerializer(fresh, context={"request": request}).data
        return Response(
            {"deck": data, "already_cloned": not created},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class ReportView(APIView):
    throttle_classes = [ReportThrottle]

    def post(self, request, slug):
        deck = public_deck_or_404(slug)
        if deck.owner_id == request.user.pk:
            raise ValidationError({"non_field_errors": ["You can't report your own deck."]})
        data = ReportCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                Report.objects.create(deck=deck, reporter=request.user, **data.validated_data)
        except IntegrityError as exc:
            raise ValidationError(
                {
                    "non_field_errors": [
                        "You've already reported this deck. An admin will look at it."
                    ]
                }
            ) from exc
        return Response({"reported": True}, status=status.HTTP_201_CREATED)


# --- Notices for the owner -----------------------------------------------------------------------


class NoticeListView(APIView):
    def get(self, request):
        rows = Notice.objects.filter(user=request.user, dismissed_at__isnull=True)[:20]
        return Response(
            [
                {
                    "id": n.pk,
                    "kind": n.kind,
                    "message": n.message,
                    "deck": n.deck_id,
                    "created_at": n.created_at,
                }
                for n in rows
            ]
        )


class NoticeDismissView(APIView):
    def post(self, request, pk):
        notice = get_object_or_404(Notice.objects.filter(user=request.user), pk=pk)
        if notice.dismissed_at is None:
            notice.dismissed_at = timezone.now()
            notice.save(update_fields=["dismissed_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


# --- Admins only: the moderation queue -----------------------------------------------------------

QUEUE_LIMIT = 100


def reports_queryset():
    return (
        Report.objects.select_related("deck", "deck__owner", "reporter", "resolved_by")
        .annotate(card_count=Count("deck__cards"))
        .order_by("created_at", "id")
    )


def with_counts(report: Report) -> dict:
    row = report_row(report)
    row["deck"]["card_count"] = report.card_count
    return row


class ReportQueueView(APIView):
    """Open reports, oldest first. `?status=resolved` or `?status=all` shows the rest."""

    permission_classes = [IsAdmin]

    def get(self, request):
        wanted = request.query_params.get("status", "open")
        rows = reports_queryset()
        if wanted == "open":
            rows = rows.filter(status=Status.OPEN)
        elif wanted == "resolved":
            rows = rows.exclude(status=Status.OPEN).order_by("-resolved_at", "-id")
        elif wanted != "all":
            raise ValidationError({"status": ["Use open, resolved or all."]})
        total = rows.count()
        return Response({"total": total, "reports": [with_counts(r) for r in rows[:QUEUE_LIMIT]]})


class ReportDetailView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request, pk):
        report = get_object_or_404(reports_queryset(), pk=pk)
        row = with_counts(report)
        cards = report.deck.cards.order_by("position", "id")[:25]
        row["cards"] = PublicCardSerializer(cards, many=True).data
        row["other_open_reports"] = (
            Report.objects.filter(deck=report.deck, status=Status.OPEN).exclude(pk=pk).count()
        )
        return Response(row)


class _Resolve(APIView):
    permission_classes = [IsAdmin]
    note_serializer = NoteSerializer

    def post(self, request, pk):
        note = self.note_serializer(data=request.data)
        note.is_valid(raise_exception=True)
        with transaction.atomic():
            report = get_object_or_404(
                Report.objects.select_for_update().select_related("deck__owner"), pk=pk
            )
            if report.status != Status.OPEN:
                return Response(
                    {
                        "error": {
                            "status": 409,
                            "code": "already_resolved",
                            "message": "Someone already dealt with this report.",
                        }
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            self.apply(request, report, note.validated_data.get("note", ""))
        return Response(with_counts(get_object_or_404(reports_queryset(), pk=pk)))


class DismissView(_Resolve):
    def apply(self, request, report, note):
        report.status = Status.DISMISSED
        report.resolved_by = request.user
        report.resolved_at = timezone.now()
        report.resolution_note = note
        report.save()


class UnpublishView(_Resolve):
    note_serializer = RequiredNoteSerializer

    def apply(self, request, report, note):
        deck = report.deck
        deck.is_public = False
        deck.share_slug = None
        deck.sharing_locked = True
        deck.sharing_note = note
        deck.save(update_fields=["is_public", "share_slug", "sharing_locked", "sharing_note"])
        now = timezone.now()
        # Every open report about this deck is settled by the same decision.
        for open_report in Report.objects.filter(deck=deck, status=Status.OPEN):
            open_report.status = Status.ACTIONED
            open_report.resolved_by = request.user
            open_report.resolved_at = now
            open_report.resolution_note = note
            open_report.save()
        transaction.on_commit(
            lambda: tell_owner(
                deck,
                "deck_unpublished",
                f"An admin unpublished your deck “{deck.title}” after a report. "
                f"Reason: {note} The public link no longer works.",
                subject="Your deck was unpublished",
            )
        )


class RestoreView(APIView):
    """Lets the owner share the deck again. The deck stays private until they choose to."""

    permission_classes = [IsAdmin]

    def post(self, request, pk):
        with transaction.atomic():
            report = get_object_or_404(
                Report.objects.select_for_update().select_related("deck__owner"), pk=pk
            )
            deck = report.deck
            if not deck.sharing_locked:
                raise ValidationError({"non_field_errors": ["This deck isn't locked."]})
            deck.sharing_locked = False
            deck.sharing_note = ""
            deck.save(update_fields=["sharing_locked", "sharing_note"])
            transaction.on_commit(
                lambda: tell_owner(
                    deck,
                    "deck_restored",
                    f"An admin lifted the block on “{deck.title}”. You can share it again.",
                    subject="You can share your deck again",
                )
            )
        return Response(with_counts(get_object_or_404(reports_queryset(), pk=pk)))
