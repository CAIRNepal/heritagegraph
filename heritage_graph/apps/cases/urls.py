from apps.cases import views
from django.urls import path

urlpatterns = [
    path("", views.case_list, name="case-list"),
    path("<slug:slug>/", views.case_detail, name="case-detail"),
]
