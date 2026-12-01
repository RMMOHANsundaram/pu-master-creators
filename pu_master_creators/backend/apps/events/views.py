import io
import base64
import logging
import qrcode
from rest_framework import generics, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from apps.gallery.views import sync_photos_from_drive
from .models import Event
from .serializers import EventListSerializer, EventDetailSerializer

logger = logging.getLogger(__name__)


def _can_manage(user, event):
    return user.is_admin_user or event.owner_id == user.id


class EventListCreateView(generics.ListCreateAPIView):
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        if self.request.user.is_admin_user:
            queryset = Event.objects.all()
        else:
            queryset = Event.objects.filter(owner=self.request.user)
        if self.request.query_params.get("archived", "false").lower() != "true":
            queryset = queryset.filter(is_archived=False)
        return queryset

    def get_serializer_class(self):
        return EventDetailSerializer if self.request.method == "POST" else EventListSerializer

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


class EventDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = EventDetailSerializer
    permission_classes = [IsAuthenticated]
    lookup_field = "id"

    def get_queryset(self):
        if self.request.user.is_admin_user:
            return Event.objects.all()
        return Event.objects.filter(owner=self.request.user)

    def destroy(self, request, *args, **kwargs):
        event = self.get_object()
        event.is_archived = True
        event.save()
        return Response({"message": f'Event "{event.name}" has been archived.'}, status=status.HTTP_200_OK)


@api_view(["GET"])
@permission_classes([AllowAny])
def event_public_info(request, event_id):
    """GET /api/events/<event_id>/public/ — Public event title & date for gallery page."""
    try:
        event = Event.objects.get(id=event_id, is_archived=False)
    except Event.DoesNotExist:
        return Response({"error": "Event not found."}, status=status.HTTP_404_NOT_FOUND)
    return Response({
        "id": str(event.id),
        "name": event.name,
        "date": event.date,
        "description": event.description,
    })


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def generate_qr_code(request, event_id):
    try:
        event = Event.objects.get(id=event_id)
    except Event.DoesNotExist:
        return Response({"error": "Event not found."}, status=status.HTTP_404_NOT_FOUND)

    if not _can_manage(request.user, event):
        return Response({"error": "Permission denied."}, status=status.HTTP_403_FORBIDDEN)

    frontend_base = (request.data.get("frontend_url") or "").strip().rstrip("/")
    if frontend_base:
        gallery_url = f"{frontend_base}/?event={event.id}"
    else:
        gallery_url = request.build_absolute_uri(f"/gallery/{event.slug}/")

    qr = qrcode.QRCode(version=1, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=4)
    qr.add_data(gallery_url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buffer = io.BytesIO()
    img.save(buffer, format="PNG")
    buffer.seek(0)
    img_b64 = base64.b64encode(buffer.getvalue()).decode("utf-8")

    event.qr_code_url = gallery_url
    event.save(update_fields=["qr_code_url"])

    return Response({
        "qr_code_image": f"data:image/png;base64,{img_b64}",
        "gallery_url": gallery_url,
        "event_id": str(event.id),
        "event_name": event.name,
    })


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def sync_event_photos(request, event_id):
    try:
        event = Event.objects.get(id=event_id)
    except Event.DoesNotExist:
        return Response({"error": "Event not found."}, status=status.HTTP_404_NOT_FOUND)

    if not _can_manage(request.user, event):
        return Response({"error": "Permission denied."}, status=status.HTTP_403_FORBIDDEN)

    if not event.drive_folder_id:
        return Response(
            {"error": "This event has no Google Drive folder ID. Set it in the event details first."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        return Response(sync_photos_from_drive(event))
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
