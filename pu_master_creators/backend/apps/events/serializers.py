import base64
import io
import re
import qrcode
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
    qr_code_image = serializers.SerializerMethodField()

    class Meta:
        model = Event
        fields = ["id", "name", "slug", "date", "drive_folder_id", "qr_code_url", "qr_code_image", "is_archived", "created_at"]
        read_only_fields = ["id", "slug", "created_at"]

    def get_qr_code_image(self, obj):
        if not obj.qr_code_url:
            return None
        qr = qrcode.QRCode(version=1, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=4)
        qr.add_data(obj.qr_code_url)
        qr.make(fit=True)
        img = qr.make_image(fill_color="black", back_color="white")
        buffer = io.BytesIO()
        img.save(buffer, format="PNG")
        img_b64 = base64.b64encode(buffer.getvalue()).decode("utf-8")
        return f"data:image/png;base64,{img_b64}"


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
