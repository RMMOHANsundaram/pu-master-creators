// Edit these settings to customise your gallery.
const isLocal =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1";

window.GALLERY_CONFIG = {
  eventName: "demo",

  // Automatically uses localhost during local testing, and your Render URL when deployed.
  // Replace the Render URL below after you deploy your backend on Render.com:
  apiBase: isLocal
    ? "http://localhost:8000"
    : "https://pu-master-creators-api.onrender.com",

  eventId: "139daefe-da83-4d5b-8719-6a12500a1148",

  // Static fallback (used only if eventId is empty):
  photos: []
};
