from django.conf import settings
from rest_framework.response import Response
from rest_framework.views import APIView

from . import service
from .provider import configured
from .serializers import GenerateSerializer
from .throttles import AiThrottle


class GenerateCardsView(APIView):
    """Notes in, suggested cards out. Nothing is saved: the person reviews them first."""

    throttle_classes = [AiThrottle]

    def post(self, request):
        data = GenerateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        cards = service.generate_cards(
            request.user, data.validated_data["notes"], data.validated_data["count"]
        )
        response = Response(
            {
                "cards": cards,
                "remaining_today": service.remaining(request.user),
                "daily_quota": settings.AI_DAILY_QUOTA_PER_USER,
            }
        )
        response["Cache-Control"] = "no-store"
        return response


class AiStatusView(APIView):
    """What the form needs before the first request: limits, and whether the AI is set up."""

    def get(self, request):
        return Response(
            {
                "available": configured(),
                "daily_quota": settings.AI_DAILY_QUOTA_PER_USER,
                "remaining_today": service.remaining(request.user),
                "max_input_chars": settings.AI_MAX_INPUT_CHARS,
                "min_input_chars": settings.AI_MIN_INPUT_CHARS,
                "max_cards": settings.AI_MAX_CARDS,
            }
        )
