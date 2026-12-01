from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from django.http import JsonResponse


def api_root(request):
    return JsonResponse({
        "service": "PU Master Creators API",
        "status": "running",
        "docs": "/api/",
        "admin": "/admin/",
    })


urlpatterns = [
    path("", api_root),
    path("admin/", admin.site.urls),
    path("api/auth/", include("apps.accounts.urls")),
    path("api/events/", include("apps.events.urls")),
    path("api/photos/", include("apps.gallery.urls")),
    path("api/drive/", include("apps.drive_integration.urls")),
    path("api/uploads/", include("apps.uploads.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
