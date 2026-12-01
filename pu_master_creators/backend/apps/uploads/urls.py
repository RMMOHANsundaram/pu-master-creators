from django.urls import path
from .views import upload_list, upload_photos, mark_synced

urlpatterns = [
    path("", upload_list, name="upload-list"),
    path("upload/", upload_photos, name="photo-upload"),
    path("<uuid:upload_id>/mark-synced/", mark_synced, name="upload-mark-synced"),
]
