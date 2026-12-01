import logging
from pathlib import Path
from django.conf import settings
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, parser_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated, IsAdminUser
from rest_framework.response import Response
from apps.events.models import Event
from .models import PhotoUpload
from .serializers import PhotoUploadSerializer
from .validators import make_unique_filename, sanitize_filename, validate_image_file

logger = logging.getLogger(__name__)


def get_event_upload_dir(event):
    safe_name = "".join(c if (c.isalnum() or c in (" ", "-", "_")) else "_" for c in event.name).replace(" ", "_")
    upload_dir = Path(settings.STUDIO_PHOTOS_DIR) / safe_name
    upload_dir.mkdir(parents=True, exist_ok=True)
    return upload_dir


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@parser_classes([MultiPartParser, FormParser])
def upload_photos(request):
    event_id = request.data.get("event_id")
    if not event_id:
        return Response({"error": "event_id is required."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        event = Event.objects.get(id=event_id, is_archived=False)
    except Event.DoesNotExist:
        return Response({"error": "Event not found or is archived."}, status=status.HTTP_404_NOT_FOUND)

    files = request.FILES.getlist("photos")
    if not files:
        return Response({"error": "No files received."}, status=status.HTTP_400_BAD_REQUEST)

    upload_dir = get_event_upload_dir(event)
    uploaded, errors = [], []

    for file in files:
        try:
            validate_image_file(file)
            safe_name = sanitize_filename(file.name)
            final_name = make_unique_filename(str(upload_dir), safe_name)
            final_path = upload_dir / final_name
            tmp_path = final_path.with_suffix(".tmp")
            with open(tmp_path, "wb+") as dest:
                for chunk in file.chunks():
                    dest.write(chunk)
            tmp_path.rename(final_path)

            record = PhotoUpload.objects.create(
                event=event,
                uploaded_by=request.user,
                original_filename=file.name,
                stored_filename=final_name,
                local_path=str(final_path),
                file_size=file.size,
                mime_type=file.content_type,
            )
            uploaded.append({
                "original_name": file.name,
                "stored_name": final_name,
                "size_bytes": file.size,
                "upload_id": str(record.id),
            })
        except Exception as e:
            errors.append({"filename": file.name, "error": str(e)})

    return Response({
        "event": event.name,
        "upload_directory": str(upload_dir),
        "uploaded": uploaded,
        "errors": errors,
        "message": f"{len(uploaded)} file(s) uploaded. {len(errors)} failed.",
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def upload_list(request):
    if request.user.is_staff or request.user.is_superuser or request.user.is_admin_user:
        qs = PhotoUpload.objects.select_related("event", "uploaded_by").all()
    else:
        qs = PhotoUpload.objects.filter(uploaded_by=request.user).select_related("event")
    if request.query_params.get("event_id"):
        qs = qs.filter(event_id=request.query_params["event_id"])
    if request.query_params.get("status"):
        qs = qs.filter(status=request.query_params["status"])
    return Response(PhotoUploadSerializer(qs, many=True).data)


@api_view(["PATCH"])
@permission_classes([IsAuthenticated, IsAdminUser])
def mark_synced(request, upload_id):
    from django.utils import timezone
    try:
        record = PhotoUpload.objects.get(id=upload_id)
    except PhotoUpload.DoesNotExist:
        return Response({"error": "Upload not found."}, status=status.HTTP_404_NOT_FOUND)
    record.status = PhotoUpload.Status.SYNCED
    record.synced_at = timezone.now()
    record.save(update_fields=["status", "synced_at"])
    return Response(PhotoUploadSerializer(record).data)
