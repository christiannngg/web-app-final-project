from django.urls import path

from .views import ExportView, ImportCommitView, ImportPreviewView

urlpatterns = [
    path("export/decks/", ExportView.as_view(), name="export-decks"),
    path("import/decks/preview/", ImportPreviewView.as_view(), name="import-preview"),
    path("import/decks/", ImportCommitView.as_view(), name="import-commit"),
]
