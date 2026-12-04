from django.urls import path

from .views import (
    AvatarView,
    ChangePasswordView,
    LoginView,
    LogoutView,
    MeView,
    ModerationSummaryView,
    RefreshView,
    RegisterView,
)

urlpatterns = [
    path("auth/register/", RegisterView.as_view(), name="auth-register"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/refresh/", RefreshView.as_view(), name="auth-refresh"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("me/", MeView.as_view(), name="me"),
    path("me/avatar/", AvatarView.as_view(), name="me-avatar"),
    path("me/password/", ChangePasswordView.as_view(), name="me-password"),
    path("moderation/summary/", ModerationSummaryView.as_view(), name="moderation-summary"),
]
