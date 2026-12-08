from rest_framework import serializers
from .models import DrivePhoto


class DrivePhotoSerializer(serializers.ModelSerializer):
    thumbnail_url = serializers.SerializerMethodField()
    preview_url = serializers.SerializerMethodField()
    download_url = serializers.SerializerMethodField()

    class Meta:
        model = DrivePhoto
        fields = [
            "drive_file_id", "name", "mime_type", "file_size",
            "width", "height", "thumbnail_url", "preview_url", "download_url", "created_time",
        ]

    def get_thumbnail_url(self, obj):
        request = self.context.get("request")
        url = f"/api/photos/{obj.drive_file_id}/thumbnail/"
        return request.build_absolute_uri(url) if request else url

    def get_preview_url(self, obj):
        request = self.context.get("request")
        url = f"/api/photos/{obj.drive_file_id}/thumbnail/?size=1600"
        return request.build_absolute_uri(url) if request else url

    def get_download_url(self, obj):
        request = self.context.get("request")
        url = f"/api/photos/{obj.drive_file_id}/download/"
        return request.build_absolute_uri(url) if request else url
