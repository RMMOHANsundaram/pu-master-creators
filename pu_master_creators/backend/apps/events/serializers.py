import re
from rest_framework import serializers
from .models import Event


def extract_drive_folder_id(value: str) -> str:
    """Accept either a raw Drive folder ID or a full Google Drive folder URL."""
    val = (value or "").strip()
    if not val:
        return ""
    match = re.search(r"/folders/([a-zA-Z0-9_-]+)", val)
    if match:
        return match.group(1)
    match_q = re.search(r"[?&]id=([a-zA-Z0-9_-]+)", val)
    if match_q:
        return match_q.group(1)
    return val


class EventListSerializer(serializers.ModelSerializer):
    class Meta:
        model = Event
        fields = ["id", "name", "slug", "date", "drive_folder_id", "qr_code_url", "is_archived", "created_at"]
        read_only_fields = ["id", "slug", "created_at"]


class EventDetailSerializer(serializers.ModelSerializer):
    gallery_url = serializers.ReadOnlyField()

    class Meta:
        model = Event
        fields = [
            "id", "name", "slug", "date", "description",
            "drive_folder_id", "qr_code_url", "gallery_url",
            "is_archived", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "slug", "gallery_url", "created_at", "updated_at"]

    def validate_drive_folder_id(self, value):
        extracted = extract_drive_folder_id(value)
        if extracted and ("/" in extracted or " " in extracted):
            raise serializers.ValidationError(
                "Could not extract a valid Drive folder ID from that link."
            )
        return extracted
