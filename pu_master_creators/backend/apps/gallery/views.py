import logging
from datetime import timedelta
from django.http import HttpResponse, StreamingHttpResponse
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.decorators import api_view, permission_classes, parser_classes, throttle_classes
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from apps.events.models import Event
from .models import DrivePhoto
from .serializers import DrivePhotoSerializer

logger = logging.getLogger(__name__)


class GalleryThrottle(AnonRateThrottle):
    rate = "120/min"


class GalleryPagination(PageNumberPagination):
    page_size = 500
    page_size_query_param = "page_size"
    max_page_size = 2000


def sync_photos_from_drive(event):
    from apps.drive_integration.drive_client import DriveClient
    client = DriveClient(user=event.owner)
    drive_files = client.list_photos_in_folder(event.drive_folder_id)

    now = timezone.now()
    objs = []
    seen_ids = set()
    for f in drive_files:
        fid = f["id"]
        seen_ids.add(fid)
        img_meta = f.get("imageMediaMetadata", {})
        objs.append(
            DrivePhoto(
                drive_file_id=fid,
                event=event,
                name=f.get("name", "photo.jpg"),
                mime_type=f.get("mimeType", "image/jpeg"),
                file_size=int(f["size"]) if f.get("size") else None,
                drive_thumbnail_link=f.get("thumbnailLink", ""),
                width=img_meta.get("width"),
                height=img_meta.get("height"),
                synced_at=now,
            )
        )

    if objs:
        DrivePhoto.objects.bulk_create(
            objs,
            update_conflicts=True,
            unique_fields=["drive_file_id"],
            update_fields=["event", "name", "mime_type", "file_size", "drive_thumbnail_link", "width", "height", "synced_at"],
        )

    # Remove photos deleted from Drive
    DrivePhoto.objects.filter(event=event).exclude(drive_file_id__in=seen_ids).delete()

    return {"message": f"Synced {len(objs)} photo(s) from Google Drive.", "event": event.name, "photo_count": len(objs)}


class EventPhotoListView(generics.ListAPIView):
    serializer_class = DrivePhotoSerializer
    pagination_class = GalleryPagination
    throttle_classes = [GalleryThrottle]
    permission_classes = [AllowAny]

    def get_queryset(self):
        event_id = self.kwargs["event_id"]
        try:
            event = Event.objects.get(id=event_id, is_archived=False)
        except Event.DoesNotExist:
            return DrivePhoto.objects.none()

        photos = DrivePhoto.objects.filter(event=event)
        force_refresh = self.request.query_params.get("refresh") == "1"
        latest_sync = photos.order_by("-synced_at").values_list("synced_at", flat=True).first()
        is_stale = latest_sync is None or (timezone.now() - latest_sync) > timedelta(minutes=15)

        if event.drive_folder_id and (force_refresh or is_stale):
            try:
                sync_photos_from_drive(event)
            except Exception as e:
                logger.warning(f"Auto-sync failed for event {event_id}: {e}")
        return DrivePhoto.objects.filter(event=event)


@api_view(["GET"])
@permission_classes([AllowAny])
def photo_detail(request, photo_id):
    try:
        photo = DrivePhoto.objects.get(drive_file_id=photo_id)
    except DrivePhoto.DoesNotExist:
        return Response({"error": "Photo not found."}, status=status.HTTP_404_NOT_FOUND)
    return Response(DrivePhotoSerializer(photo, context={"request": request}).data)


@api_view(["GET"])
@permission_classes([AllowAny])
def photo_thumbnail(request, photo_id):
    try:
        photo = DrivePhoto.objects.select_related("event__owner").get(drive_file_id=photo_id)
        try:
            size = min(max(int(request.query_params.get("size", 480)), 200), 2000)
        except ValueError:
            size = 480
        from apps.drive_integration.drive_client import DriveClient
        client = DriveClient(user=photo.event.owner)
        content, mime_type = client.get_thumbnail(photo_id, size=size, cached_link=photo.drive_thumbnail_link)
        if not content:
            return HttpResponse(status=404)
        resp = HttpResponse(content, content_type=mime_type)
        resp["Cache-Control"] = "public, max-age=3600"
        return resp
    except DrivePhoto.DoesNotExist:
        return HttpResponse(status=404)
    except FileNotFoundError as e:
        return Response({"error": str(e)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    except Exception as e:
        logger.error(f"Thumbnail proxy error for {photo_id}: {e}")
        return HttpResponse(status=502)


@api_view(["GET"])
@permission_classes([AllowAny])
def photo_download(request, photo_id):
    try:
        photo = DrivePhoto.objects.select_related("event__owner").get(drive_file_id=photo_id)
    except DrivePhoto.DoesNotExist:
        return Response({"error": "Photo not found."}, status=status.HTTP_404_NOT_FOUND)

    try:
        from apps.drive_integration.drive_client import DriveClient
        client = DriveClient(user=photo.event.owner)
        file_stream, mime_type = client.download_file(photo_id, mime_type=photo.mime_type)
        response = StreamingHttpResponse(streaming_content=file_stream, content_type=mime_type)
        response["Content-Disposition"] = f'attachment; filename="{photo.name}"'
        response["X-Accel-Buffering"] = "no"
        response["Cache-Control"] = "private, max-age=3600"
        if photo.file_size:
            response["Content-Length"] = str(photo.file_size)
        return response
    except FileNotFoundError as e:
        return Response({"error": str(e)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    except Exception as e:
        logger.error(f"Download proxy error for {photo_id}: {e}")
        return Response({"error": "Download failed. Please try again."}, status=status.HTTP_502_BAD_GATEWAY)


@api_view(["POST"])
@permission_classes([AllowAny])
@parser_classes([MultiPartParser, FormParser])
@throttle_classes([GalleryThrottle])
def face_search(request, event_id):
    """
    POST /api/events/<event_id>/face-search/

    Accepts a selfie image (field: 'selfie').
    Processes the selfie in memory (never stored) and returns matching event photos.
    """
    selfie = request.FILES.get("selfie")
    if not selfie:
        return Response(
            {"error": "No selfie image provided."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if selfie.size > 15 * 1024 * 1024:
        return Response(
            {"error": "Selfie image must be under 15 MB."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        event = Event.objects.get(id=event_id, is_archived=False)
    except Event.DoesNotExist:
        return Response({"error": "Event not found."}, status=status.HTTP_404_NOT_FOUND)

    try:
        if event.drive_folder_id:
            sync_photos_from_drive(event)

        from .face_service import search_faces_in_event
        selfie_bytes = selfie.read()
        matches = search_faces_in_event(event, selfie_bytes)

        results = []
        for photo, score in matches:
            data = DrivePhotoSerializer(photo, context={"request": request}).data
            data["match_confidence"] = round(score * 100, 1)
            results.append(data)

        return Response({
            "event": event.name,
            "count": len(results),
            "results": results,
        })
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.error(f"Face search failed for event {event_id}: {e}")
        return Response(
            {"error": "Face search failed. Please try again."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
