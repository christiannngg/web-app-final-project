from django.db.models import Count
from django.utils import timezone
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import IsOwner
from apps.decks.models import Deck
from apps.decks.serializers import DeckSerializer
from apps.study.clock import day_bounds, user_zone

from .queries import search_cards, search_decks
from .serializers import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    CardHitSerializer,
    SearchParamsSerializer,
)


class SearchPagination(PageNumberPagination):
    page_size = DEFAULT_PAGE_SIZE
    page_size_query_param = "page_size"
    max_page_size = MAX_PAGE_SIZE

    def get_paginated_response(self, data):
        return Response(
            {
                "count": self.page.paginator.count,
                "page": self.page.number,
                "pages": self.page.paginator.num_pages,
                "page_size": self.page.paginator.per_page,
                "results": data,
            }
        )


class BaseSearchView(APIView):
    permission_classes = [IsOwner]

    def search(self, request, params, day_end):
        raise NotImplementedError

    def serialize(self, page, request, day_end):
        raise NotImplementedError

    def get(self, request):
        serializer = SearchParamsSerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        params = serializer.validated_data
        _, day_end = day_bounds(timezone.now(), user_zone(request.user))

        paginator = SearchPagination()
        page = paginator.paginate_queryset(
            self.search(request, params, day_end), request, view=self
        )
        return paginator.get_paginated_response(self.serialize(page, request, day_end))


class DeckSearchView(BaseSearchView):
    def search(self, request, params, day_end):
        decks = search_decks(request.user, params, day_end)
        return (
            decks.prefetch_related("tags")
            .annotate(card_count=Count("cards"))
            .order_by(*Deck._meta.ordering)
        )

    def serialize(self, page, request, day_end):
        return DeckSerializer(page, many=True, context={"request": request}).data


class CardSearchView(BaseSearchView):
    def search(self, request, params, day_end):
        return search_cards(request.user, params, day_end)

    def serialize(self, page, request, day_end):
        return CardHitSerializer(page, many=True, context={"day_end": day_end}).data
