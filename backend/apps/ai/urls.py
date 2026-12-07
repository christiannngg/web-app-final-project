from django.urls import path

from .views import AiStatusView, GenerateCardsView

urlpatterns = [
    path("ai/cards/", GenerateCardsView.as_view(), name="ai-cards"),
    path("ai/status/", AiStatusView.as_view(), name="ai-status"),
]
