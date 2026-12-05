from rest_framework.routers import DefaultRouter

from .views import DatasetSubmissionViewSet

router = DefaultRouter()
router.register(r"dataset-submissions", DatasetSubmissionViewSet, basename="dataset-submission")

urlpatterns = router.urls
