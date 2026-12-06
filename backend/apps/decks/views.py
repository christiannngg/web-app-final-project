from django.db import transaction
from django.db.models import Count, Max
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ModelViewSet

from apps.core.permissions import IsOwner

from .models import MAX_CARDS_PER_DECK, Card, Deck, Folder, prune_tags
from .serializers import (
    ORDER_MISMATCH,
    TOO_MANY_CARDS,
    BulkCardsSerializer,
    CardOrderSerializer,
    CardSerializer,
    DeckSerializer,
    FolderSerializer,
)


class DeckViewSet(ModelViewSet):
    """The caller's own decks.

    The queryset is limited to `request.user`, so anyone else's deck is a 404 (admins included):
    the API never confirms that it exists. IsOwner is a second check on top of that.
    """

    serializer_class = DeckSerializer
    permission_classes = [IsOwner]
    owner_field = "owner"

    def get_queryset(self):
        return (
            Deck.objects.filter(owner=self.request.user)
            .select_related("owner")
            .prefetch_related("tags")
            .annotate(card_count=Count("cards"))
            .order_by(*Deck._meta.ordering)  # a counting query drops the default order
        )

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)

    def perform_destroy(self, instance):
        with transaction.atomic():
            instance.delete()
            prune_tags(self.request.user)  # tags only that deck used go with it


class FolderViewSet(ModelViewSet):
    """The caller's own folders. Deleting one leaves its decks in place, as "Unfiled"."""

    serializer_class = FolderSerializer
    permission_classes = [IsOwner]
    owner_field = "owner"

    def get_queryset(self):
        return (
            Folder.objects.filter(owner=self.request.user)
            .annotate(deck_count=Count("decks"))
            .order_by(*Folder._meta.ordering)
        )

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


# --- Cards: always reached through a deck the caller owns ---------------------------------------


def own_deck(request, deck_pk, *, lock=False) -> Deck:
    """The deck in the address if it is the caller's, otherwise 404.

    `lock` makes other changes to the same deck wait until this one is saved, so two requests can't
    hand out the same position or slip past the card limit.
    """
    decks = Deck.objects.filter(owner=request.user)
    if lock:
        decks = decks.select_for_update()
    return get_object_or_404(decks, pk=deck_pk)


def touch(deck: Deck) -> None:
    """Changing a card counts as changing its deck, which moves it up the deck list."""
    Deck.objects.filter(pk=deck.pk).update(updated_at=timezone.now())


def append_cards(deck: Deck, rows: list[dict]) -> list[Card]:
    """Adds cards after the last one. The caller holds the deck lock."""
    if deck.cards.count() + len(rows) > MAX_CARDS_PER_DECK:
        raise ValidationError({"non_field_errors": [TOO_MANY_CARDS]})
    last = deck.cards.aggregate(last=Max("position"))["last"] or 0
    cards = Card.objects.bulk_create(
        Card(deck=deck, position=last + offset, **row) for offset, row in enumerate(rows, start=1)
    )
    touch(deck)
    return cards


class CardListView(APIView):
    permission_classes = [IsOwner]

    def get(self, request, deck_pk):
        deck = own_deck(request, deck_pk)
        return Response(CardSerializer(deck.cards.all(), many=True).data)

    def post(self, request, deck_pk):
        with transaction.atomic():
            deck = own_deck(request, deck_pk, lock=True)
            serializer = CardSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            card = append_cards(deck, [serializer.validated_data])[0]
        return Response(CardSerializer(card).data, status=status.HTTP_201_CREATED)


class CardBulkView(APIView):
    permission_classes = [IsOwner]

    def post(self, request, deck_pk):
        with transaction.atomic():
            deck = own_deck(request, deck_pk, lock=True)
            serializer = BulkCardsSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            cards = append_cards(deck, serializer.validated_data["cards"])
        return Response(CardSerializer(cards, many=True).data, status=status.HTTP_201_CREATED)


class CardOrderView(APIView):
    """Takes every card id in the new order."""

    permission_classes = [IsOwner]

    def put(self, request, deck_pk):
        with transaction.atomic():
            deck = own_deck(request, deck_pk, lock=True)
            serializer = CardOrderSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            ids = serializer.validated_data["ids"]
            cards = {card.pk: card for card in deck.cards.all()}
            # Exactly this deck's cards, each once: nothing missing, repeated or borrowed.
            if len(ids) != len(cards) or set(ids) != cards.keys():
                raise ValidationError({"ids": [ORDER_MISMATCH]})
            for position, pk in enumerate(ids, start=1):
                cards[pk].position = position
            Card.objects.bulk_update(cards.values(), ["position"])
            touch(deck)
        return Response(status=status.HTTP_204_NO_CONTENT)


class CardDetailView(APIView):
    permission_classes = [IsOwner]
    owner_field = "deck.owner"

    def get_card(self, request, deck_pk, pk) -> Card:
        # Both ids must match: your card under another deck's address is not found either.
        card = get_object_or_404(
            Card.objects.select_related("deck__owner"),
            pk=pk,
            deck_id=deck_pk,
            deck__owner=request.user,
        )
        self.check_object_permissions(request, card)
        return card

    def patch(self, request, deck_pk, pk):
        card = self.get_card(request, deck_pk, pk)
        serializer = CardSerializer(card, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            serializer.save()
            touch(card.deck)
        return Response(serializer.data)

    def delete(self, request, deck_pk, pk):
        card = self.get_card(request, deck_pk, pk)
        with transaction.atomic():
            card.delete()
            touch(card.deck)
        return Response(status=status.HTTP_204_NO_CONTENT)
