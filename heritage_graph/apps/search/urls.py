from django.urls import path

from . import views

urlpatterns = [
    path("", views.search_records, name="search-records"),
    path("vocabulary/", views.search_vocabulary, name="search-vocabulary"),
    path("click/", views.search_click, name="search-click"),
]
