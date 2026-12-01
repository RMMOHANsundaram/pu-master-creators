from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    class Role(models.TextChoices):
        ADMIN = "admin", "Administrator"
        PHOTOGRAPHER = "photographer", "Photographer"

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.PHOTOGRAPHER)
    phone = models.CharField(max_length=20, blank=True)

    class Meta:
        verbose_name = "User"
        verbose_name_plural = "Users"

    def __str__(self):
        return f"{self.username} ({self.get_role_display()})"

    @property
    def is_admin_user(self):
        return self.role == self.Role.ADMIN or self.is_staff or self.is_superuser

    @property
    def is_photographer(self):
        return self.role == self.Role.PHOTOGRAPHER
