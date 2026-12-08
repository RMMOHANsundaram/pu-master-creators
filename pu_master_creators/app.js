const cfg = window.GALLERY_CONFIG || { eventName: "Event Gallery", photos: [] };
const gallery = document.getElementById("gallery");
const countEl = document.getElementById("photoCount");
const galleryTitle = document.getElementById("galleryTitle");
const selectedCount = document.getElementById("selectedCount");
const downloadBtn = document.getElementById("downloadBtn");
const selectBtn = document.getElementById("selectBtn");
const refreshBtn = document.getElementById("refreshBtn");
const searchInput = document.getElementById("searchInput");
const clearFaceFilterBtn = document.getElementById("clearFaceFilterBtn");

// Lightbox elements
const lightbox = document.getElementById("lightbox");
const largeImg = document.getElementById("large");
const lightboxCaption = document.getElementById("lightboxCaption");
const lightboxDownload = document.getElementById("lightboxDownload");

// Face scan modal elements
const faceModal = document.getElementById("faceModal");
const openFaceScanBtn = document.getElementById("openFaceScanBtn");
const closeFaceModal = document.getElementById("closeFaceModal");
const tabCamera = document.getElementById("tabCamera");
const tabUpload = document.getElementById("tabUpload");
const cameraPanel = document.getElementById("cameraPanel");
const uploadPanel = document.getElementById("uploadPanel");
const faceVideo = document.getElementById("faceVideo");
const faceCanvas = document.getElementById("faceCanvas");
const cameraPlaceholder = document.getElementById("cameraPlaceholder");
const captureSearchBtn = document.getElementById("captureSearchBtn");
const selfieFileInput = document.getElementById("selfieFileInput");
const selfieFileLabel = document.getElementById("selfieFileLabel");
const uploadSearchBtn = document.getElementById("uploadSearchBtn");
const faceStatus = document.getElementById("faceStatus");

document.getElementById("eventName").textContent = cfg.eventName || "Event Gallery";

let allPhotos = [];       // Full list from backend or config
let displayedPhotos = []; // Currently visible (after search or face filter)
let isFaceFiltered = false;
let current = 0;
let mediaStream = null;
let activeEventId = "";
let activeApiBase = "http://localhost:8000";

function chosen() {
  return [...gallery.querySelectorAll("input:checked")].map((x) => ({
    url: x.dataset.download,
    name: x.dataset.name,
  }));
}

function updateSelectionUI() {
  const n = chosen().length;
  const sc = document.getElementById("selectedCount");
  if (sc) sc.textContent = n;
  downloadBtn.disabled = !n;
  selectBtn.textContent =
    displayedPhotos.length && n === displayedPhotos.length ? "Clear selection" : "Select all";
}

function showSkeletons(n = 6) {
  gallery.innerHTML = "";
  for (let i = 0; i < n; i++) {
    const sk = document.createElement("div");
    sk.className = "skeleton";
    gallery.append(sk);
  }
}

function applyFilters() {
  const q = (searchInput.value || "").trim().toLowerCase();
  const base = displayedPhotos;
  const filtered = q ? base.filter((p) => (p.name || "").toLowerCase().includes(q)) : base;
  renderGrid(filtered);
}

function renderGrid(list) {
  gallery.innerHTML = "";
  const label = isFaceFiltered ? "matching photo" : "photo";
  countEl.textContent = isFaceFiltered
    ? `Showing ${list.length} ${list.length === 1 ? label : label + "s"} (out of ${allPhotos.length} total)`
    : `Total photos: ${list.length}`;
  const heroPill = document.getElementById("heroPhotoCount");
  if (heroPill) {
    heroPill.textContent = allPhotos.length ? `${allPhotos.length} PHOTOS` : "PHOTO GALLERY";
  }
  galleryTitle.textContent = isFaceFiltered ? "Your matched photos" : "Event gallery";
  clearFaceFilterBtn.classList.toggle("hidden", !isFaceFiltered);

  if (!list.length) {
    gallery.innerHTML = isFaceFiltered
      ? '<div class="empty"><strong>No matching photos found.</strong><br>Try scanning again in brighter lighting, or click <em>Show all photos</em>.</div>'
      : '<div class="empty"><strong>No photos to display yet.</strong><br>Upload photos to your Google Drive folder and click <strong>Refresh</strong>.</div>';
    updateSelectionUI();
    return;
  }

  list.forEach((photo, i) => {
    const item = document.createElement("div");
    item.className = "photo";

    const img = document.createElement("img");
    img.src = photo.thumbnail;
    img.alt = photo.name || `Event photo ${i + 1}`;
    img.loading = "lazy";
    img.onerror = () => {
      item.style.display = "none";
    };

    const check = document.createElement("input");
    check.type = "checkbox";
    check.setAttribute("aria-label", `Select ${photo.name || "photo"}`);
    check.dataset.download = photo.download;
    check.dataset.name = photo.name || `photo-${i + 1}.jpg`;
    check.addEventListener("click", (e) => e.stopPropagation());
    check.addEventListener("change", updateSelectionUI);

    const overlay = document.createElement("div");
    overlay.className = "photo-overlay";
    const nameSpan = document.createElement("span");
    nameSpan.className = "photo-name";
    nameSpan.textContent = photo.name || `Photo ${i + 1}`;
    const dlLink = document.createElement("a");
    dlLink.className = "quick-dl";
    dlLink.href = photo.download;
    dlLink.download = photo.name || "photo.jpg";
    dlLink.textContent = "↓ Save";
    dlLink.addEventListener("click", (e) => e.stopPropagation());
    overlay.append(nameSpan, dlLink);

    item.append(img, check, overlay);

    if (photo.confidence) {
      const badge = document.createElement("span");
      badge.className = "match-badge";
      badge.textContent = `${photo.confidence}% match`;
      item.append(badge);
    }

    item.addEventListener("click", () => openLightbox(list, i));
    gallery.append(item);
  });

  updateSelectionUI();
}

let lightboxList = [];

function openLightbox(list, i) {
  lightboxList = list;
  current = i;
  updateLightboxView();
  lightbox.classList.add("open");
}

function updateLightboxView() {
  const p = lightboxList[current];
  if (!p) return;
  largeImg.src = p.thumbnail;
  lightboxCaption.textContent = `${p.name || "Photo"} (${current + 1} / ${lightboxList.length})`;
  lightboxDownload.href = p.download;
  lightboxDownload.download = p.name || "photo.jpg";
}

function moveLightbox(d) {
  if (!lightboxList.length) return;
  current = (current + d + lightboxList.length) % lightboxList.length;
  updateLightboxView();
}

document.getElementById("close").onclick = () => lightbox.classList.remove("open");
document.getElementById("prev").onclick = () => moveLightbox(-1);
document.getElementById("next").onclick = () => moveLightbox(1);
lightbox.onclick = (e) => {
  if (e.target.id === "lightbox") lightbox.classList.remove("open");
};

document.addEventListener("keydown", (e) => {
  if (!lightbox.classList.contains("open")) return;
  if (e.key === "Escape") lightbox.classList.remove("open");
  if (e.key === "ArrowLeft") moveLightbox(-1);
  if (e.key === "ArrowRight") moveLightbox(1);
});

selectBtn.onclick = () => {
  const boxes = [...gallery.querySelectorAll("input")];
  const all = boxes.length && boxes.every((x) => x.checked);
  boxes.forEach((x) => (x.checked = !all));
  updateSelectionUI();
};

downloadBtn.onclick = async () => {
  const files = chosen();
  if (!files.length) return;
  downloadBtn.disabled = true;
  downloadBtn.textContent = "Starting download…";
  for (const file of files) {
    const a = document.createElement("a");
    a.href = file.url;
    a.download = file.name || "photo.jpg";
    document.body.appendChild(a);
    a.click();
    a.remove();
    await new Promise((r) => setTimeout(r, 120));
  }
  downloadBtn.innerHTML = 'Download selected <span id="selectedCount">0</span>';
  updateSelectionUI();
};

searchInput.addEventListener("input", applyFilters);

clearFaceFilterBtn.onclick = () => {
  isFaceFiltered = false;
  displayedPhotos = allPhotos;
  applyFilters();
};

refreshBtn.onclick = () => loadGallery(true);

// ── Face Scan Modal Logic ────────────────────────────────────────────────────

function setFaceStatus(msg, type = "") {
  faceStatus.textContent = msg;
  faceStatus.className = "face-status" + (type ? " " + type : "");
}

function stopCamera() {
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  faceVideo.srcObject = null;
  cameraPlaceholder.classList.remove("hidden");
  captureSearchBtn.disabled = true;
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    cameraPlaceholder.textContent = "Camera unavailable on this browser.";
    setFaceStatus("Camera not supported here. Please switch to 'Upload Selfie'.", "error");
    return;
  }
  if (mediaStream) return;
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 540 } },
    });
    faceVideo.srcObject = mediaStream;
    cameraPlaceholder.classList.add("hidden");
    captureSearchBtn.disabled = false;
    setFaceStatus("Position your face inside the oval and click 'Scan & Find Photos'.");
  } catch (err) {
    cameraPlaceholder.textContent = "Camera permission blocked.";
    setFaceStatus("Camera access denied. Allow camera permission or use 'Upload Selfie'.", "error");
  }
}

openFaceScanBtn.onclick = () => {
  setFaceStatus("");
  tabCamera.classList.add("active");
  tabUpload.classList.remove("active");
  cameraPanel.classList.remove("hidden");
  uploadPanel.classList.add("hidden");
  faceModal.classList.add("open");
  startCamera();
};

closeFaceModal.onclick = () => {
  stopCamera();
  faceModal.classList.remove("open");
};

faceModal.onclick = (e) => {
  if (e.target === faceModal) {
    stopCamera();
    faceModal.classList.remove("open");
  }
};

tabCamera.onclick = () => {
  tabCamera.classList.add("active");
  tabUpload.classList.remove("active");
  cameraPanel.classList.remove("hidden");
  uploadPanel.classList.add("hidden");
  setFaceStatus("");
  startCamera();
};

tabUpload.onclick = () => {
  stopCamera();
  tabUpload.classList.add("active");
  tabCamera.classList.remove("active");
  uploadPanel.classList.remove("hidden");
  cameraPanel.classList.add("hidden");
  setFaceStatus("");
};

selfieFileInput.onchange = () => {
  const file = selfieFileInput.files[0];
  selfieFileLabel.textContent = file ? `Selected: ${file.name}` : "Click to choose a clear selfie (JPG, PNG, WebP)";
  uploadSearchBtn.disabled = !file;
};

async function runFaceSearch(blobOrFile) {
  if (!activeEventId) {
    setFaceStatus("No event is configured in config.js.", "error");
    return;
  }

  setFaceStatus("Scanning your face and matching event photos… (first scan may take a few seconds)");
  captureSearchBtn.disabled = true;
  uploadSearchBtn.disabled = true;

  try {
    const form = new FormData();
    form.append("consent", "true");
    form.append("selfie", blobOrFile, "selfie.jpg");

    const res = await fetch(`${activeApiBase}/api/events/${activeEventId}/face-search/`, {
      method: "POST",
      body: form,
    });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || `Server error (${res.status})`);
    }

    const matched = (data.results || []).map((p) => ({
      name: p.name,
      thumbnail: p.thumbnail_url,
      download: p.download_url,
      confidence: p.match_confidence,
    }));

    isFaceFiltered = true;
    displayedPhotos = matched;
    applyFilters();

    setFaceStatus(`Found ${matched.length} matching photo(s)!`, "success");
    setTimeout(() => {
      stopCamera();
      faceModal.classList.remove("open");
    }, 650);
  } catch (err) {
    setFaceStatus(err.message, "error");
  } finally {
    captureSearchBtn.disabled = !mediaStream;
    uploadSearchBtn.disabled = !selfieFileInput.files.length;
  }
}

captureSearchBtn.onclick = () => {
  if (!mediaStream) return;
  faceCanvas.width = faceVideo.videoWidth || 640;
  faceCanvas.height = faceVideo.videoHeight || 480;
  const ctx = faceCanvas.getContext("2d");
  ctx.drawImage(faceVideo, 0, 0, faceCanvas.width, faceCanvas.height);
  faceCanvas.toBlob((blob) => {
    if (blob) runFaceSearch(blob);
  }, "image/jpeg", 0.92);
};

uploadSearchBtn.onclick = () => {
  const file = selfieFileInput.files[0];
  if (file) runFaceSearch(file);
};

// ── Initial Gallery Loader ───────────────────────────────────────────────────

async function loadGallery(forceRefresh = false) {
  const params = new URLSearchParams(window.location.search);
  activeEventId = params.get("event") || cfg.eventId || "";
  activeApiBase = (cfg.apiBase || "http://localhost:8000").replace(/\/$/, "");

  if (activeEventId) {
    countEl.textContent = "Loading photos from Google Drive…";
    showSkeletons(6);
    try {
      fetch(`${activeApiBase}/api/events/${activeEventId}/public/`)
        .then((r) => (r.ok ? r.json() : null))
        .then((ev) => {
          if (ev && ev.name) document.getElementById("eventName").textContent = ev.name;
        })
        .catch(() => {});

      const items = [];
      let nextUrl = `${activeApiBase}/api/events/${activeEventId}/photos/?page_size=500${forceRefresh ? "&refresh=1" : ""}`;
      while (nextUrl) {
        const res = await fetch(nextUrl);
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const data = await res.json();
        const pageItems = data.results || data || [];
        items.push(...pageItems);
        nextUrl = data.next || null;
      }

      allPhotos = items.map((p) => ({
        name: p.name,
        thumbnail: p.thumbnail_url,
        download: p.download_url,
      }));
      isFaceFiltered = false;
      displayedPhotos = allPhotos;
      applyFilters();
      return;
    } catch (err) {
      countEl.textContent = "Could not load photos";
      gallery.innerHTML = `<div class="empty"><strong>Could not connect to backend API.</strong><br>${err.message}<br>Make sure Django is running at <code>${activeApiBase}</code>.</div>`;
      return;
    }
  }

  allPhotos = (cfg.photos || []).map((src) => ({
    name: src.split("/").pop() || "photo.jpg",
    thumbnail: src,
    download: src,
  }));
  displayedPhotos = allPhotos;
  applyFilters();
}

loadGallery();
