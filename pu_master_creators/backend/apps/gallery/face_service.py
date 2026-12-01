# ============================================================
# Face Detection & Recognition Service — PU Master Creators
# ============================================================
# Uses OpenCV's built-in YuNet (face detector) + SFace (face
# recognizer) ONNX models from OpenCV Zoo.
#
# Privacy & Security:
#   - Customer selfies are processed in memory and NEVER saved.
#   - Explicit consent is required before running a scan.
#   - Face embeddings are stored in FaceData for event photos
#     and can be erased via FaceData.soft_delete().
# ============================================================

import logging
import urllib.request
from pathlib import Path

import cv2
import numpy as np
from django.conf import settings

from .models import DrivePhoto, FaceData

logger = logging.getLogger(__name__)

MODELS_DIR = Path(settings.BASE_DIR) / "models"
YUNET_PATH = MODELS_DIR / "face_detection_yunet_2023mar.onnx"
SFACE_PATH = MODELS_DIR / "face_recognition_sface_2021dec.onnx"

YUNET_URL = (
    "https://github.com/opencv/opencv_zoo/raw/main/models/"
    "face_detection_yunet/face_detection_yunet_2023mar.onnx"
)
SFACE_URL = (
    "https://github.com/opencv/opencv_zoo/raw/main/models/"
    "face_recognition_sface/face_recognition_sface_2021dec.onnx"
)

# Official OpenCV SFace cosine similarity threshold (higher = stricter)
COSINE_THRESHOLD = 0.363


def ensure_models_downloaded():
    """Download YuNet & SFace ONNX models once if they don't exist yet."""
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    if not YUNET_PATH.exists():
        logger.info("Downloading YuNet face detection model...")
        urllib.request.urlretrieve(YUNET_URL, str(YUNET_PATH))
    if not SFACE_PATH.exists():
        logger.info("Downloading SFace face recognition model...")
        urllib.request.urlretrieve(SFACE_URL, str(SFACE_PATH))


def _decode_image(image_bytes):
    """Decode raw image bytes into an OpenCV BGR numpy array."""
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Could not decode image. Please use JPEG, PNG, or WebP.")
    return img


def _resize_if_large(img, max_dim=1200):
    """Resize large images while preserving aspect ratio for fast detection."""
    h, w = img.shape[:2]
    if max(h, w) <= max_dim:
        return img
    scale = max_dim / float(max(h, w))
    return cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)


def extract_faces_from_bytes(image_bytes):
    """
    Detect all faces in an image and compute 128-D SFace embeddings.

    Returns:
        list[dict]: Each dict has bbox_x, bbox_y, bbox_w, bbox_h,
                    confidence, and embedding (list of 128 floats).
    """
    ensure_models_downloaded()
    img = _resize_if_large(_decode_image(image_bytes))
    h, w = img.shape[:2]

    detector = cv2.FaceDetectorYN.create(
        str(YUNET_PATH),
        "",
        (w, h),
        score_threshold=0.6,
        nms_threshold=0.3,
        top_k=5000,
    )
    recognizer = cv2.FaceRecognizerSF.create(str(SFACE_PATH), "")

    _, faces = detector.detect(img)
    if faces is None or len(faces) == 0:
        return []

    results = []
    for face in faces:
        # Align & crop the face, then compute 128-D embedding
        aligned = recognizer.alignCrop(img, face)
        feature = recognizer.feature(aligned)  # shape (1, 128)
        x, y, bw, bh = face[0], face[1], face[2], face[3]
        confidence = float(face[-1])

        results.append({
            "bbox_x": float(x) / w,
            "bbox_y": float(y) / h,
            "bbox_w": float(bw) / w,
            "bbox_h": float(bh) / h,
            "confidence": confidence,
            "embedding": feature.flatten().tolist(),
        })

    return results


def index_event_photos(event):
    """
    Index faces for all un-indexed photos in an event.
    Uses Drive thumbnails at 1000px for fast, accurate detection.
    """
    from apps.drive_integration.drive_client import DriveClient

    pending_photos = DrivePhoto.objects.filter(event=event, faces_indexed=False)
    if not pending_photos.exists():
        return 0

    client = DriveClient(user=event.owner)
    indexed_count = 0

    for photo in pending_photos:
        try:
            content, _ = client.get_thumbnail(photo.drive_file_id, size=1000)
            if not content:
                # Fallback to full download if thumbnail unavailable
                stream, _ = client.download_file(photo.drive_file_id)
                content = b"".join(stream)

            faces = extract_faces_from_bytes(content)
            for f in faces:
                FaceData.objects.create(
                    photo=photo,
                    bbox_x=f["bbox_x"],
                    bbox_y=f["bbox_y"],
                    bbox_w=f["bbox_w"],
                    bbox_h=f["bbox_h"],
                    embedding=f["embedding"],
                    detection_confidence=f["confidence"],
                    consent_given=True,
                )

            photo.faces_indexed = True
            photo.save(update_fields=["faces_indexed"])
            indexed_count += 1
        except Exception as e:
            logger.warning(f"Face indexing failed for {photo.name} ({photo.drive_file_id}): {e}")

    return indexed_count


def search_faces_in_event(event, selfie_bytes, threshold=COSINE_THRESHOLD):
    """
    Find all photos in `event` that match the face in `selfie_bytes`.
    Selfie bytes are processed in memory and never saved.

    Returns:
        list[tuple[DrivePhoto, float]]: Matched photos sorted by similarity desc.
    """
    selfie_faces = extract_faces_from_bytes(selfie_bytes)
    if not selfie_faces:
        raise ValueError("No face detected in your selfie. Please look directly at the camera in good lighting.")

    # Use the largest / highest-confidence face in the selfie
    primary_face = max(
        selfie_faces,
        key=lambda f: f["bbox_w"] * f["bbox_h"] * f["confidence"],
    )
    query_vec = np.array(primary_face["embedding"], dtype=np.float32).reshape(1, -1)

    # Ensure all photos in this event are indexed
    index_event_photos(event)

    recognizer = cv2.FaceRecognizerSF.create(str(SFACE_PATH), "")
    face_rows = FaceData.objects.filter(
        photo__event=event,
        deleted_at__isnull=True,
        embedding__isnull=False,
    ).select_related("photo")

    best_by_photo = {}
    for row in face_rows:
        target_vec = np.array(row.embedding, dtype=np.float32).reshape(1, -1)
        score = float(recognizer.match(query_vec, target_vec, cv2.FaceRecognizerSF_FR_COSINE))
        if score >= threshold:
            pid = row.photo.drive_file_id
            if pid not in best_by_photo or score > best_by_photo[pid][1]:
                best_by_photo[pid] = (row.photo, score)

    matches = sorted(best_by_photo.values(), key=lambda item: item[1], reverse=True)
    return matches
