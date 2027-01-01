from django.urls import path

from . import views

RECORD = "<uuid:entity_id>/"

urlpatterns = [
    path("assigned/", views.AssignedView.as_view(), name="review-support-assigned"),
    path(
        "decisions/<uuid:decision_id>/reason/",
        views.DecisionReasonView.as_view(),
        name="review-support-decision-reason",
    ),
    path(RECORD, views.SupportSummaryView.as_view(), name="review-support-summary"),
    path(
        RECORD + "interest/",
        views.InterestView.as_view(),
        name="review-support-interest",
    ),
    path(
        RECORD + "experts/",
        views.ExpertListView.as_view(),
        name="review-support-experts",
    ),
    path(
        RECORD + "escalations/",
        views.EscalationView.as_view(),
        name="review-support-escalations",
    ),
    path(
        RECORD + "claims/",
        views.ClaimCheckView.as_view(),
        name="review-support-claims",
    ),
    path(
        RECORD + "reasons/",
        views.ReasonListView.as_view(),
        name="review-support-reasons",
    ),
    path(
        RECORD + "settlement/",
        views.SettlementView.as_view(),
        name="review-support-settlement",
    ),
    path(RECORD + "follow/", views.FollowView.as_view(), name="review-support-follow"),
]
