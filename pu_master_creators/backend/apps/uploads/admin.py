from django.contrib import admin
from .models import PhotoUpload


@admin.register(PhotoUpload)
class PhotoUploadAdmin(admin.ModelAdmin):
    list_display = ["original_filename", "event", "uploaded_by", "file_size", "status", "uploaded_at", "synced_at"]
    list_filter = ["status", "event", "uploaded_by"]
    search_fields = ["original_filename", "event__name", "uploaded_by__username"]
    readonly_fields = ["id", "uploaded_at", "synced_at"]
