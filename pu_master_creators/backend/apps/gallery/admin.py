from django.contrib import admin
from .models import DrivePhoto, FaceData


@admin.register(DrivePhoto)
class DrivePhotoAdmin(admin.ModelAdmin):
    list_display = ["name", "event", "mime_type", "file_size", "synced_at"]
    list_filter = ["event", "mime_type"]
    search_fields = ["name", "drive_file_id"]
    readonly_fields = ["drive_file_id", "synced_at"]


@admin.register(FaceData)
class FaceDataAdmin(admin.ModelAdmin):
    list_display = ["id", "photo", "consent_given", "created_at", "deleted_at"]
    list_filter = ["consent_given", "deleted_at"]
    readonly_fields = ["id", "created_at"]
