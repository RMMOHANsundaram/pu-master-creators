from django.urls import path
from .views import drive_credentials, oauth_start, oauth_callback, drive_status, list_drive_folders

urlpatterns = [
    path("credentials/", drive_credentials, name="drive-credentials"),
    path("oauth/start/", oauth_start, name="drive-oauth-start"),
    path("oauth/callback/", oauth_callback, name="drive-oauth-callback"),
    path("status/", drive_status, name="drive-status"),
    path("folders/", list_drive_folders, name="drive-folders"),
]
