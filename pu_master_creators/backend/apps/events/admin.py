from django.contrib import admin
from .models import Event


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ["name", "date", "drive_folder_id", "is_archived", "created_at"]
    list_filter = ["is_archived", "date"]
    search_fields = ["name", "description"]
    readonly_fields = ["id", "slug", "gallery_url", "created_at", "updated_at"]
    actions = ["sync_photos_action"]
    fieldsets = [
        ("Basic Info", {"fields": ["id", "name", "slug", "date", "description"]}),
        ("Google Drive", {"fields": ["drive_folder_id"]}),
        ("Gallery & QR Code", {"fields": ["qr_code_url", "gallery_url", "is_archived"]}),
        ("Timestamps", {"fields": ["created_at", "updated_at"], "classes": ["collapse"]}),
    ]

    def sync_photos_action(self, request, queryset):
        from apps.gallery.views import sync_photos_from_drive
        total = 0
        for event in queryset:
            if event.drive_folder_id:
                res = sync_photos_from_drive(event)
                total += res.get("photo_count", 0)
        self.message_user(request, f"Synced {total} photo(s) from Google Drive.")
    sync_photos_action.short_description = "Sync photos from Google Drive"
