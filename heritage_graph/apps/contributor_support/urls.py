from django.urls import path

from . import views

urlpatterns = [
    path("records/", views.RecordChoicesView.as_view()),
    path("records/<uuid:entity_id>/visibility/", views.VisibilityView.as_view()),
    path("records/<uuid:entity_id>/oral-accounts/", views.OralAccountsView.as_view()),
    path("records/<uuid:entity_id>/photos/", views.RecordPhotosView.as_view()),
    path("records/<uuid:entity_id>/inscriptions/", views.InscriptionsView.as_view()),
    path("oral-accounts/<uuid:pk>/", views.OralAccountDetailView.as_view()),
    path("inscriptions/<uuid:pk>/review/", views.InscriptionReviewView.as_view()),
    path("field-notes/", views.FieldNotesView.as_view()),
    path("field-notes/<uuid:pk>/", views.FieldNoteDetailView.as_view()),
    path("observances/", views.ObservancesView.as_view()),
    path("sightings/", views.SightingsView.as_view()),
    path("sightings/<uuid:pk>/review/", views.SightingReviewView.as_view()),
    path("photos/<uuid:pk>/", views.PhotoView.as_view()),
]
