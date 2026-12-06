from django.urls import path

from .views import CardSearchView, DeckSearchView

urlpatterns = [
    path("search/decks/", DeckSearchView.as_view(), name="search-decks"),
    path("search/cards/", CardSearchView.as_view(), name="search-cards"),
]
