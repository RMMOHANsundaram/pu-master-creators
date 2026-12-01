from django.urls import path
from .views import EventListCreateView, EventDetailView, event_public_info, generate_qr_code, sync_event_photos
from apps.gallery.views import EventPhotoListView, face_search

urlpatterns = [
    path("", EventListCreateView.as_view(), name="event-list-create"),
    path("<uuid:id>/", EventDetailView.as_view(), name="event-detail"),
    path("<uuid:event_id>/public/", event_public_info, name="event-public-info"),
    path("<uuid:event_id>/qr-code/", generate_qr_code, name="event-qr-code"),
    path("<uuid:event_id>/sync/", sync_event_photos, name="event-sync"),
    path("<uuid:event_id>/photos/", EventPhotoListView.as_view(), name="event-photos"),
    path("<uuid:event_id>/face-search/", face_search, name="event-face-search"),
]
