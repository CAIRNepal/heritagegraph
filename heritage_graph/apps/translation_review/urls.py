from rest_framework.routers import DefaultRouter

from .views import TranslationSuggestionViewSet

router = DefaultRouter()
router.register("suggestions", TranslationSuggestionViewSet, basename="translation-suggestion")

urlpatterns = router.urls
