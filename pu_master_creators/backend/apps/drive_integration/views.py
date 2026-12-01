import logging
import os
from django.contrib.auth import get_user_model
from django.core import signing
from django.http import HttpResponse
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .drive_client import DriveClient, get_oauth_flow, save_credentials
from .models import PhotographerDriveConfig

logger = logging.getLogger(__name__)
User = get_user_model()


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def drive_credentials(request):
    """
    GET  /api/drive/credentials/ — Check if custom Client ID/Secret are set.
    POST /api/drive/credentials/ — Save photographer's Client ID & Secret (encrypted).
    """
    cfg, _ = PhotographerDriveConfig.objects.get_or_create(user=request.user)
    if request.method == "GET":
        return Response({
            "has_custom_credentials": bool(cfg.client_id and cfg.encrypted_client_secret),
            "client_id": cfg.client_id,
            "connected": bool(cfg.encrypted_token_json),
            "connected_email": cfg.connected_email,
        })

    client_id = (request.data.get("client_id") or "").strip()
    client_secret = (request.data.get("client_secret") or "").strip()

    cfg.client_id = client_id
    if client_secret:
        cfg.set_client_secret(client_secret)
    elif not client_id:
        cfg.encrypted_client_secret = ""
    cfg.save()

    return Response({
        "saved": True,
        "has_custom_credentials": bool(cfg.client_id and cfg.encrypted_client_secret),
        "client_id": cfg.client_id,
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def oauth_start(request):
    try:
        flow = get_oauth_flow(user=request.user)
        signed_state = signing.dumps({"uid": request.user.id}, salt="drive-oauth")
        auth_url, _ = flow.authorization_url(
            access_type="offline",
            prompt="consent",
            state=signed_state,
        )
        return Response({"auth_url": auth_url})
    except ValueError as e:
        return Response({"error": str(e)}, status=400)
    except Exception as e:
        return Response({"error": f"OAuth start failed: {e}"}, status=500)


@api_view(["GET"])
@permission_classes([AllowAny])
def oauth_callback(request):
    error = request.query_params.get("error")
    if error:
        return HttpResponse(f"<h2>Authorization denied: {error}</h2>", status=400)

    code = request.query_params.get("code")
    state = request.query_params.get("state")
    if not code:
        return HttpResponse("<h2>Missing authorization code.</h2>", status=400)

    user = None
    if state:
        try:
            payload = signing.loads(state, salt="drive-oauth", max_age=600)
            user = User.objects.filter(id=payload.get("uid")).first()
        except Exception:
            user = None

    try:
        os.environ["OAUTHLIB_RELAX_TOKEN_SCOPE"] = "1"
        flow = get_oauth_flow(user=user)
        flow.fetch_token(code=code)
        creds = flow.credentials

        save_credentials(creds, user=user)
        email = ""
        try:
            info = DriveClient(user=user).check_connection()
            email = info.get("user", {}).get("emailAddress", "")
            if email:
                save_credentials(creds, user=user, connected_email=email)
        except Exception:
            pass

        return HttpResponse(
            f"""<!doctype html><html><body style="font-family:Arial,sans-serif;text-align:center;padding:60px;background:#faf8f4;color:#25221f">
            <h2>Google Drive Connected!</h2>
            <p>{f"Connected account: <strong>{email}</strong>" if email else "Your account is ready."}</p>
            <p>You can close this tab and return to your Studio Portal.</p>
            <script>if(window.opener){{window.opener.postMessage({{driveConnected:true,email:{repr(email)}}},'*');}}</script>
            </body></html>"""
        )
    except Exception as e:
        return HttpResponse(f"<h2>Failed to complete authorization: {e}</h2>", status=500)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def drive_status(request):
    try:
        return Response(DriveClient(user=request.user).check_connection())
    except FileNotFoundError:
        return Response({"connected": False, "message": "Google Drive not connected yet."})
    except Exception as e:
        return Response({"connected": False, "error": str(e)}, status=500)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def list_drive_folders(request):
    try:
        folders = DriveClient(user=request.user).list_event_folders()
        return Response({"count": len(folders), "folders": folders})
    except FileNotFoundError as e:
        return Response({"error": str(e)}, status=503)
    except ValueError as e:
        return Response({"error": str(e)}, status=404)
    except Exception as e:
        return Response({"error": str(e)}, status=500)
