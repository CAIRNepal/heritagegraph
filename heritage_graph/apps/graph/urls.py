from apps.graph import open_data_views
from apps.graph.partner_views import PartnerInstitutionViewSet
from apps.graph.sparql_proxy import CARESparqlProxyView
from django.urls import include, path
from rest_framework.routers import DefaultRouter

router = DefaultRouter()
router.register(
    r"partner-institutions",
    PartnerInstitutionViewSet,
    basename="partner-institution",
)

urlpatterns = [
    path("", include(router.urls)),
    path("sparql/", CARESparqlProxyView.as_view(), name="graph-sparql-proxy"),
    path("snapshot/", open_data_views.snapshot, name="graph-snapshot"),
    path("snapshot/download/", open_data_views.snapshot_download, name="graph-snapshot-download"),
    path("changes/", open_data_views.changes, name="graph-changes"),
    path("gaps/", open_data_views.gaps, name="graph-gaps"),
]
