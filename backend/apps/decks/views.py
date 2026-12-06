from rest_framework.viewsets import ModelViewSet

from apps.core.permissions import IsOwner

from .models import Deck
from .serializers import DeckSerializer


class DeckViewSet(ModelViewSet):
    """The caller's own decks.

    The queryset is limited to `request.user`, so anyone else's deck is a 404 (admins included):
    the API never confirms that it exists. IsOwner is a second check on top of that.
    """

    serializer_class = DeckSerializer
    permission_classes = [IsOwner]
    owner_field = "owner"

    def get_queryset(self):
        return Deck.objects.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)
