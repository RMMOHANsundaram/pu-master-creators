import os
import re
from django.conf import settings
from PIL import Image
from rest_framework.exceptions import ValidationError

ALLOWED_MIME_TYPES = {
    "image/jpeg": [".jpg", ".jpeg"],
    "image/png": [".png"],
    "image/webp": [".webp"],
    "image/tiff": [".tiff", ".tif"],
}
MAX_FILE_SIZE = getattr(settings, "MAX_UPLOAD_SIZE", 50 * 1024 * 1024)


def validate_image_file(file):
    content_type = getattr(file, "content_type", "application/octet-stream")
    if content_type not in ALLOWED_MIME_TYPES:
        raise ValidationError(f"'{file.name}' has unsupported type '{content_type}'. Allowed: JPEG, PNG, WebP, TIFF.")
    if file.size > MAX_FILE_SIZE:
        raise ValidationError(f"'{file.name}' exceeds maximum allowed size ({MAX_FILE_SIZE // (1024 * 1024)} MB).")
    try:
        file.seek(0)
        img = Image.open(file)
        img.verify()
    except Exception:
        raise ValidationError(f"'{file.name}' is not a valid image file.")
    finally:
        file.seek(0)


def sanitize_filename(filename):
    filename = os.path.basename(filename)
    name, ext = os.path.splitext(filename)
    name = re.sub(r"[^\w\s\-]", "", name).strip().replace(" ", "_") or "photo"
    ext = ext.lower()
    all_exts = [e for exts in ALLOWED_MIME_TYPES.values() for e in exts]
    if ext not in all_exts:
        raise ValidationError(f"Extension '{ext}' is not allowed.")
    return f"{name}{ext}"


def make_unique_filename(directory, filename):
    base, ext = os.path.splitext(filename)
    counter = 1
    candidate = filename
    while os.path.exists(os.path.join(directory, candidate)):
        candidate = f"{base}_{counter}{ext}"
        counter += 1
    return candidate
