from rest_framework import serializers
from .models import PhotoUpload


class PhotoUploadSerializer(serializers.ModelSerializer):
    event_name = serializers.CharField(source="event.name", read_only=True)
    uploaded_by_username = serializers.CharField(source="uploaded_by.username", read_only=True)
    file_size_mb = serializers.SerializerMethodField()

    class Meta:
        model = PhotoUpload
        fields = [
            "id", "event", "event_name", "uploaded_by", "uploaded_by_username",
            "original_filename", "stored_filename", "file_size", "file_size_mb",
            "mime_type", "status", "uploaded_at", "synced_at",
        ]
        read_only_fields = ["id", "uploaded_by", "stored_filename", "local_path", "status", "uploaded_at", "synced_at"]

    def get_file_size_mb(self, obj):
        return round(obj.file_size / (1024 * 1024), 2)
