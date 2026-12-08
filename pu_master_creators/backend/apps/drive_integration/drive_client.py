import datetime
import io
import json
import logging
from pathlib import Path
import requests as http_requests
from requests.adapters import HTTPAdapter
from django.conf import settings
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import Flow
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

logger = logging.getLogger(__name__)
SCOPES = ["https://www.googleapis.com/auth/drive.readonly"]

# Persistent HTTP session for connection pooling / keep-alive to Google APIs
_HTTP_SESSION = http_requests.Session()
_HTTP_SESSION.mount("https://", HTTPAdapter(pool_connections=20, pool_maxsize=20))

# In-memory credential cache keyed by user_id (or "global") to skip repeated DB + decryption
_CREDS_CACHE = {}


def _resolve_client_creds(user=None, cfg=None):
    """Return (client_id, client_secret) for user if configured, else global .env."""
    if user is not None:
        if cfg is None:
            from .models import PhotographerDriveConfig
            cfg = PhotographerDriveConfig.objects.filter(user=user).first()
        if cfg and cfg.client_id and cfg.encrypted_client_secret:
            return cfg.client_id, cfg.get_client_secret()
    return settings.GOOGLE_CLIENT_ID, settings.GOOGLE_CLIENT_SECRET


def get_credentials(user=None, force_refresh=False):
    cache_key = user.id if user is not None else "global"
    cached = _CREDS_CACHE.get(cache_key)
    if cached and not force_refresh:
        if not cached.expired:
            return cached
        if cached.refresh_token:
            cached.refresh(Request(session=_HTTP_SESSION))
            save_credentials(cached, user=user)
            return cached

    # 1. Try per-user encrypted token in database first (single query)
    if user is not None:
        from .models import PhotographerDriveConfig
        cfg = PhotographerDriveConfig.objects.filter(user=user).first()
        if cfg and cfg.encrypted_token_json:
            client_id, client_secret = _resolve_client_creds(user=user, cfg=cfg)
            token_data = json.loads(cfg.get_token_json())
            expiry = None
            if token_data.get("expiry"):
                try:
                    expiry = datetime.datetime.fromisoformat(token_data["expiry"])
                except ValueError:
                    expiry = None
            creds = Credentials(
                token=token_data.get("token"),
                refresh_token=token_data.get("refresh_token"),
                token_uri=token_data.get("token_uri", "https://oauth2.googleapis.com/token"),
                client_id=client_id,
                client_secret=client_secret,
                scopes=SCOPES,
                expiry=expiry,
            )
            if (force_refresh or creds.expired) and creds.refresh_token:
                creds.refresh(Request(session=_HTTP_SESSION))
                save_credentials(creds, user=user)
            _CREDS_CACHE[cache_key] = creds
            return creds

    # 2. Fallback to global .google_token.json (for legacy/admin events)
    token_file = Path(settings.GOOGLE_TOKEN_FILE)
    if not token_file.exists():
        raise FileNotFoundError("Google Drive not connected yet.")
    with open(token_file, "r") as fh:
        token_data = json.load(fh)
    creds = Credentials(
        token=token_data.get("token"),
        refresh_token=token_data.get("refresh_token"),
        token_uri=token_data.get("token_uri", "https://oauth2.googleapis.com/token"),
        client_id=settings.GOOGLE_CLIENT_ID,
        client_secret=settings.GOOGLE_CLIENT_SECRET,
        scopes=SCOPES,
    )
    if (force_refresh or creds.expired) and creds.refresh_token:
        creds.refresh(Request(session=_HTTP_SESSION))
        save_credentials(creds, user=None)
    _CREDS_CACHE[cache_key] = creds
    return creds


def save_credentials(creds, user=None, connected_email=""):
    cache_key = user.id if user is not None else "global"
    _CREDS_CACHE[cache_key] = creds
    data = {
        "token": creds.token,
        "refresh_token": creds.refresh_token,
        "token_uri": creds.token_uri,
        "scopes": list(creds.scopes) if creds.scopes else SCOPES,
        "expiry": creds.expiry.isoformat() if getattr(creds, "expiry", None) else None,
    }
    if user is not None:
        from .models import PhotographerDriveConfig
        cfg, _ = PhotographerDriveConfig.objects.get_or_create(user=user)
        cfg.set_token_json(json.dumps(data))
        if connected_email:
            cfg.connected_email = connected_email
        cfg.save()
        return

    token_file = Path(settings.GOOGLE_TOKEN_FILE)
    with open(token_file, "w") as fh:
        json.dump(data, fh, indent=2)


def get_oauth_flow(user=None):
    client_id, client_secret = _resolve_client_creds(user)
    if not client_id or not client_secret:
        raise ValueError("Google Client ID and Client Secret are required.")
    client_config = {
        "web": {
            "client_id": client_id,
            "client_secret": client_secret,
            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "redirect_uris": [settings.GOOGLE_REDIRECT_URI],
        }
    }
    return Flow.from_client_config(client_config, scopes=SCOPES, redirect_uri=settings.GOOGLE_REDIRECT_URI)


class DriveClient:
    def __init__(self, user=None):
        self.user = user
        self.creds = get_credentials(user=user)
        self._service = None

    @property
    def service(self):
        if self._service is None:
            self._service = build("drive", "v3", credentials=self.creds)
        return self._service

    def _get_root_folder_id(self):
        folder_name = settings.GOOGLE_DRIVE_ROOT_FOLDER
        query = f"name='{folder_name}' and mimeType='application/vnd.google-apps.folder' and trashed=false"
        result = self.service.files().list(q=query, fields="files(id, name)", pageSize=1).execute()
        files = result.get("files", [])
        if not files:
            raise ValueError(f"No folder named '{folder_name}' found in Google Drive.")
        return files[0]["id"]

    def list_event_folders(self):
        root_id = self._get_root_folder_id()
        query = f"'{root_id}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false"
        result = self.service.files().list(
            q=query, fields="files(id, name, createdTime, modifiedTime)", orderBy="createdTime desc", pageSize=100
        ).execute()
        return result.get("files", [])

    def list_photos_in_folder(self, folder_id, page_token=None, page_size=1000):
        mime_types = ["image/jpeg", "image/png", "image/webp", "image/tiff", "image/heic", "image/heif"]
        mime_filter = " or ".join(f"mimeType='{m}'" for m in mime_types)
        query = f"'{folder_id}' in parents and ({mime_filter}) and trashed=false"
        fields = "nextPageToken, files(id, name, mimeType, size, thumbnailLink, imageMediaMetadata(width, height), createdTime)"
        all_files = []
        token = page_token
        while True:
            kwargs = {"q": query, "fields": fields, "pageSize": page_size, "orderBy": "createdTime"}
            if token:
                kwargs["pageToken"] = token
            result = self.service.files().list(**kwargs).execute()
            all_files.extend(result.get("files", []))
            token = result.get("nextPageToken")
            if not token:
                break
        return all_files

    def get_file_info(self, file_id):
        return self.service.files().get(
            fileId=file_id, fields="id, name, mimeType, size, thumbnailLink, imageMediaMetadata"
        ).execute()

    def get_thumbnail(self, file_id, size=400, cached_link=""):
        thumbnail_link = cached_link
        if not thumbnail_link:
            file_info = self.service.files().get(fileId=file_id, fields="thumbnailLink").execute()
            thumbnail_link = file_info.get("thumbnailLink", "")
        if not thumbnail_link:
            return b"", "image/jpeg"

        def _fetch(link):
            if "=s" in link:
                link = link.rsplit("=s", 1)[0] + f"=s{size}"
            auth_headers = {}
            self.creds.apply(auth_headers)
            return _HTTP_SESSION.get(link, headers=auth_headers, timeout=15)

        resp = _fetch(thumbnail_link)
        if resp.status_code == 401 and self.creds.refresh_token:
            self.creds = get_credentials(user=self.user, force_refresh=True)
            resp = _fetch(thumbnail_link)
        if resp.status_code in (403, 404, 410) and cached_link:
            # Refresh expired thumbnailLink from Drive once
            file_info = self.service.files().get(fileId=file_id, fields="thumbnailLink").execute()
            fresh_link = file_info.get("thumbnailLink", "")
            if fresh_link:
                resp = _fetch(fresh_link)
        resp.raise_for_status()
        return resp.content, resp.headers.get("Content-Type", "image/jpeg")

    def download_file(self, file_id, mime_type="image/jpeg"):
        """Stream directly from Google Drive using keep-alive session and small initial chunks."""
        url = f"https://www.googleapis.com/drive/v3/files/{file_id}?alt=media"

        def _open():
            auth_headers = {}
            self.creds.apply(auth_headers)
            return _HTTP_SESSION.get(url, headers=auth_headers, stream=True, timeout=30)

        resp = _open()
        if resp.status_code == 401 and self.creds.refresh_token:
            resp.close()
            self.creds = get_credentials(user=self.user, force_refresh=True)
            resp = _open()

        resp.raise_for_status()
        content_type = resp.headers.get("Content-Type") or mime_type

        def stream():
            try:
                for chunk in resp.iter_content(chunk_size=16384):
                    if chunk:
                        yield chunk
            finally:
                resp.close()

        return stream(), content_type

    def check_connection(self):
        try:
            about = self.service.about().get(fields="user, storageQuota").execute()
            return {"connected": True, "user": about.get("user", {}), "storage": about.get("storageQuota", {})}
        except HttpError as e:
            return {"connected": False, "error": str(e)}
