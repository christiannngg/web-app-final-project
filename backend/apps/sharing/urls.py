from django.urls import path

from .views import (
    CloneView,
    DeckShareView,
    DismissView,
    NoticeDismissView,
    NoticeListView,
    PublicDeckView,
    ReportDetailView,
    ReportQueueView,
    ReportView,
    RestoreView,
    UnpublishView,
)

urlpatterns = [
    path("decks/<int:pk>/share/", DeckShareView.as_view(), name="deck-share"),
    # "shared" can never be mistaken for a deck id, so these sit beside the int routes safely.
    path("decks/shared/<str:slug>/", PublicDeckView.as_view(), name="public-deck"),
    path("decks/shared/<str:slug>/clone/", CloneView.as_view(), name="public-deck-clone"),
    path("decks/shared/<str:slug>/report/", ReportView.as_view(), name="public-deck-report"),
    path("notices/", NoticeListView.as_view(), name="notice-list"),
    path("notices/<int:pk>/dismiss/", NoticeDismissView.as_view(), name="notice-dismiss"),
    path("moderation/reports/", ReportQueueView.as_view(), name="report-queue"),
    path("moderation/reports/<int:pk>/", ReportDetailView.as_view(), name="report-detail"),
    path("moderation/reports/<int:pk>/dismiss/", DismissView.as_view(), name="report-dismiss"),
    path(
        "moderation/reports/<int:pk>/unpublish/", UnpublishView.as_view(), name="report-unpublish"
    ),
    path("moderation/reports/<int:pk>/restore/", RestoreView.as_view(), name="report-restore"),
]
