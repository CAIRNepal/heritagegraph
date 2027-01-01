from django.urls import path

from . import contributor_aids_views as views

urlpatterns = [
    path("record-access/", views.record_access, name="contributor-record-access"),
    path("places/", views.places_near, name="contributor-places"),
    path("statement/", views.statement, name="contributor-statement"),
    path("where-used/", views.where_used, name="contributor-where-used"),
]
