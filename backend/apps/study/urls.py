from django.urls import path

from .views import DueView, ReviewView, StatsView, SummaryView, UnsubscribeView

urlpatterns = [
    path("study/due/", DueView.as_view(), name="study-due"),
    path("study/review/", ReviewView.as_view(), name="study-review"),
    path("study/stats/", StatsView.as_view(), name="study-stats"),
    path("study/summary/", SummaryView.as_view(), name="study-summary"),
    path("reminders/unsubscribe/", UnsubscribeView.as_view(), name="reminders-unsubscribe"),
]
