"""Routes for the admin workspace pages (see ``admin_insights``)."""

from django.urls import path

from . import admin_insights as views

BASE = "platform-admin/insights/"

urlpatterns = [
    path(f"{BASE}flags/", views.FlagInboxView.as_view()),
    path(f"{BASE}source-gaps/", views.SourceGapsView.as_view()),
    path(f"{BASE}publication/", views.PublicationHealthView.as_view()),
    path(f"{BASE}publication/<uuid:pk>/retry/", views.PublicationRetryView.as_view()),
    path(f"{BASE}datasets/", views.DatasetLedgerView.as_view()),
    path(f"{BASE}sources/", views.SourceListView.as_view()),
    path(f"{BASE}sources/<uuid:pk>/citations/", views.SourceCitationsView.as_view()),
    path(f"{BASE}bottlenecks/", views.ReviewBottlenecksView.as_view()),
    path(f"{BASE}coverage/", views.ReviewerCoverageView.as_view()),
    path(f"{BASE}contributors/<uuid:pk>/", views.ContributorHistoryView.as_view()),
    path(f"{BASE}search-demand/", views.SearchDemandView.as_view()),
    path(f"{BASE}ai/", views.AIControlsView.as_view()),
]
