import uuid
from django.db import models


class DrivePhoto(models.Model):
    drive_file_id = models.CharField(primary_key=True, max_length=200)
    event = models.ForeignKey("events.Event", on_delete=models.CASCADE, related_name="photos")
    name = models.CharField(max_length=500)
    mime_type = models.CharField(max_length=100, default="image/jpeg")
    file_size = models.BigIntegerField(null=True, blank=True)
    drive_thumbnail_link = models.URLField(blank=True)
    width = models.IntegerField(null=True, blank=True)
    height = models.IntegerField(null=True, blank=True)
    created_time = models.DateTimeField(null=True, blank=True)
    faces_indexed = models.BooleanField(default=False)
    synced_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        verbose_name = "Drive Photo"
        verbose_name_plural = "Drive Photos"

    def __str__(self):
        return f"{self.name} ({self.event.name})"


class FaceData(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    photo = models.ForeignKey(DrivePhoto, on_delete=models.CASCADE, related_name="faces")
    bbox_x = models.FloatField(null=True, blank=True)
    bbox_y = models.FloatField(null=True, blank=True)
    bbox_w = models.FloatField(null=True, blank=True)
    bbox_h = models.FloatField(null=True, blank=True)
    embedding = models.JSONField(null=True, blank=True)
    detection_confidence = models.FloatField(null=True, blank=True)
    consent_given = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "Face Data"
        verbose_name_plural = "Face Data"
        indexes = [
            models.Index(fields=["photo"]),
            models.Index(fields=["consent_given", "deleted_at"]),
        ]

    def __str__(self):
        return f"Face in {self.photo.name}"

    def soft_delete(self):
        from django.utils import timezone
        self.deleted_at = timezone.now()
        self.embedding = None
        self.consent_given = False
        self.save(update_fields=["deleted_at", "embedding", "consent_given"])
