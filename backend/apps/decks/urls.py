# Listed by hand rather than with a router, so every route is visible here and in the test that
# checks each one requires a login.
from django.urls import path

from .views import DeckViewSet

deck_list = DeckViewSet.as_view({"get": "list", "post": "create"})
deck_detail = DeckViewSet.as_view(
    {"get": "retrieve", "patch": "partial_update", "delete": "destroy"}
)

urlpatterns = [
    path("decks/", deck_list, name="deck-list"),
    path("decks/<int:pk>/", deck_detail, name="deck-detail"),
]
