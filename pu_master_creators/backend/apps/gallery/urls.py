from django.urls import path
from .views import photo_detail, photo_thumbnail, photo_download

urlpatterns = [
    path("<str:photo_id>/", photo_detail, name="photo-detail"),
    path("<str:photo_id>/thumbnail/", photo_thumbnail, name="photo-thumbnail"),
    path("<str:photo_id>/download/", photo_download, name="photo-download"),
]
