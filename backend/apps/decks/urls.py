# Listed by hand rather than with a router, so every route is visible here and in the test that
# checks each one requires a login.
from django.urls import path

from .views import (
    CardBulkView,
    CardDetailView,
    CardListView,
    CardOrderView,
    DeckViewSet,
    FolderViewSet,
)

deck_list = DeckViewSet.as_view({"get": "list", "post": "create"})
deck_detail = DeckViewSet.as_view(
    {"get": "retrieve", "patch": "partial_update", "delete": "destroy"}
)

folder_list = FolderViewSet.as_view({"get": "list", "post": "create"})
folder_detail = FolderViewSet.as_view(
    {"get": "retrieve", "patch": "partial_update", "delete": "destroy"}
)

urlpatterns = [
    path("folders/", folder_list, name="folder-list"),
    path("folders/<int:pk>/", folder_detail, name="folder-detail"),
    path("decks/", deck_list, name="deck-list"),
    path("decks/<int:pk>/", deck_detail, name="deck-detail"),
    path("decks/<int:deck_pk>/cards/", CardListView.as_view(), name="card-list"),
    path("decks/<int:deck_pk>/cards/bulk/", CardBulkView.as_view(), name="card-bulk"),
    path("decks/<int:deck_pk>/cards/order/", CardOrderView.as_view(), name="card-order"),
    path("decks/<int:deck_pk>/cards/<int:pk>/", CardDetailView.as_view(), name="card-detail"),
]
