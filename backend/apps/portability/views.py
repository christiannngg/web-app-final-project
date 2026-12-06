from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.views import AnyAccept
from apps.core.permissions import IsOwner
from apps.decks.models import Deck

from . import export, importer
from .formats import MAX_FILE_BYTES
from .report import build_report
from .throttles import ExportThrottle, ImportThrottle

# Room for the multipart envelope around the file.
ENVELOPE_BYTES = 64 * 1024
TOO_LARGE = (
    f"That file is larger than {MAX_FILE_BYTES // (1024 * 1024)} MB. Split it into smaller files."
)


class FileTooLarge(APIException):
    status_code = status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
    default_detail = TOO_LARGE
    default_code = "file_too_large"


class ExportParamsSerializer(serializers.Serializer):
    deck = serializers.IntegerField(required=False, min_value=1)


class ExportView(APIView):
    """The caller's own decks as a CSV file: one deck with `?deck=<id>`, otherwise all of them."""

    permission_classes = [IsOwner]
    content_negotiation_class = AnyAccept  # a browser may ask for text/csv; JSON is not the answer
    throttle_classes = [ExportThrottle]

    def get(self, request):
        params = ExportParamsSerializer(data=request.query_params)
        params.is_valid(raise_exception=True)
        deck_id = params.validated_data.get("deck")
        deck = None
        if deck_id is not None:
            deck = get_object_or_404(Deck.objects.filter(owner=request.user), pk=deck_id)

        response = StreamingHttpResponse(
            export.stream_csv(export.decks_for(request.user, deck_id)),
            content_type="text/csv; charset=utf-8",
        )
        name = export.file_name(deck, timezone.now().date())
        response["Content-Disposition"] = f'attachment; filename="{name}"'
        response["Cache-Control"] = "private, no-store"
        return response


class ImportView(APIView):
    """Checks an uploaded CSV, and saves it when `commit` is true. Always the same report."""

    permission_classes = [IsOwner]
    parser_classes = [MultiPartParser]
    throttle_classes = [ImportThrottle]
    commit = False

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        # Refuse a huge upload from its declared size, before reading any of it.
        try:
            declared = int(request.META.get("CONTENT_LENGTH") or 0)
        except ValueError:
            declared = 0
        if declared > MAX_FILE_BYTES + ENVELOPE_BYTES:
            raise FileTooLarge

    def post(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            raise ValidationError({"file": ["Choose a CSV file to import."]})
        if not upload.name.lower().endswith(".csv"):
            raise ValidationError({"file": ["The file must be a .csv file."]})
        if upload.size > MAX_FILE_BYTES:
            raise FileTooLarge
        data = upload.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES:
            raise FileTooLarge

        parsed = importer.parse(data)
        if self.commit:
            try:
                plan, created = importer.commit(request.user, parsed)
            except importer.ImportConflict:
                raise ValidationError(
                    {"file": ["Your decks changed while importing. Nothing was saved. Try again."]}
                ) from None
            return Response(build_report(plan, committed=bool(created)))
        return Response(build_report(importer.make_plan(request.user, parsed), committed=False))


class ImportPreviewView(ImportView):
    commit = False


class ImportCommitView(ImportView):
    commit = True
