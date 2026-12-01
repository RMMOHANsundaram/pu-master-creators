import uuid
from django.contrib.auth import get_user_model
from django.db import models

User = get_user_model()


class PhotoUpload(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending rclone Sync"
        SYNCED = "synced", "Synced to Google Drive"
        FAILED = "failed", "Sync Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey("events.Event", on_delete=models.CASCADE, related_name="uploads")
    uploaded_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name="uploads")
    original_filename = models.CharField(max_length=500)
    stored_filename = models.CharField(max_length=500)
    local_path = models.CharField(max_length=1000)
    file_size = models.BigIntegerField()
    mime_type = models.CharField(max_length=100)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    uploaded_at = models.DateTimeField(auto_now_add=True)
    synced_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-uploaded_at"]
        verbose_name = "Photo Upload"
        verbose_name_plural = "Photo Uploads"

    def __str__(self):
        return f"{self.original_filename} -> {self.event.name} ({self.status})"
