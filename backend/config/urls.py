from django.conf import settings
from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("api/", include("apps.core.urls")),
    path("api/", include("apps.accounts.urls")),
    path("api/", include("apps.decks.urls")),
    path("api/", include("apps.study.urls")),
    path("api/", include("apps.search.urls")),
    path("api/", include("apps.portability.urls")),
    path("api/", include("apps.sharing.urls")),
    path("api/", include("apps.ai.urls")),
]

if settings.ADMIN_ENABLED:
    urlpatterns.append(path("admin/", admin.site.urls))
