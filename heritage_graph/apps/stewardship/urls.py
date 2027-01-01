from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("log", views.ActionLogViewSet, basename="action-log")
router.register("accounts", views.AccountViewSet, basename="account")
router.register("reports", views.TakedownReportViewSet, basename="takedown-report")
router.register("hides", views.RecordHideViewSet, basename="record-hide")
router.register("records", views.RecordViewSet, basename="stewarded-record")
router.register(
    "anonymisation", views.AnonymisationViewSet, basename="anonymisation-request"
)
router.register("tokens", views.ApiTokenOversightViewSet, basename="token-oversight")
router.register("sign-ins", views.SignInFailureViewSet, basename="sign-in-failure")
router.register(
    "organisations", views.OrganisationViewSet, basename="organisation-verification"
)
router.register("watchlist", views.WatchlistViewSet, basename="living-person")
router.register(
    "authorities", views.CommunityAuthorityViewSet, basename="community-authority"
)

urlpatterns = router.urls
