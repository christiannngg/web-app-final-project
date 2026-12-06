from django.urls import path

from .views import DueView, ReviewView, SummaryView

urlpatterns = [
    path("study/due/", DueView.as_view(), name="study-due"),
    path("study/review/", ReviewView.as_view(), name="study-review"),
    path("study/summary/", SummaryView.as_view(), name="study-summary"),
]
