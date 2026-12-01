from django.contrib.auth import get_user_model
from django.db import models

from .crypto import decrypt_value, encrypt_value

User = get_user_model()


class PhotographerDriveConfig(models.Model):
    """Per-photographer Google Drive OAuth credentials & encrypted tokens."""

    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name="drive_config",
    )
    client_id = models.CharField(max_length=300, blank=True)
    encrypted_client_secret = models.TextField(blank=True)
    encrypted_token_json = models.TextField(blank=True)
    connected_email = models.EmailField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Photographer Drive Config"
        verbose_name_plural = "Photographer Drive Configs"

    def __str__(self):
        return f"DriveConfig({self.user.username})"

    def set_client_secret(self, raw_secret: str):
        self.encrypted_client_secret = encrypt_value(raw_secret)

    def get_client_secret(self) -> str:
        return decrypt_value(self.encrypted_client_secret)

    def set_token_json(self, raw_json: str):
        self.encrypted_token_json = encrypt_value(raw_json)

    def get_token_json(self) -> str:
        return decrypt_value(self.encrypted_token_json)
