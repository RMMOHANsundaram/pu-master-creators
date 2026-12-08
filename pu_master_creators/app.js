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
const favFilterBtn = document.getElementById("favFilterBtn");
const floatingBar = document.getElementById("floatingBar");
const floatingCount = document.getElementById("floatingCount");
const floatingClearBtn = document.getElementById("floatingClearBtn");
const floatingDownloadBtn = document.getElementById("floatingDownloadBtn");
const backTopBtn = document.getElementById("backTopBtn");
const toastEl = document.getElementById("toast");
const multiDlOverlay = document.getElementById("multiDlOverlay");
const multiDlTitle = document.getElementById("multiDlTitle");
const multiDlSub = document.getElementById("multiDlSub");
const multiDlFill = document.getElementById("multiDlFill");
const multiDlPct = document.getElementById("multiDlPct");

const LENS_SVG = `<svg viewBox="0 0 64 64" width="40" height="40"><circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" stroke-width="2.5" opacity="0.3"/><circle cx="32" cy="32" r="22" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="10 6"/><polygon points="32,14 40,24 24,24" fill="currentColor" opacity="0.8"/><polygon points="48,26 42,38 35,25" fill="currentColor" opacity="0.65"/><polygon points="44,44 30,44 37,33" fill="currentColor" opacity="0.8"/><polygon points="20,44 26,32 33,44" fill="currentColor" opacity="0.65"/><polygon points="16,26 29,26 22,37" fill="currentColor" opacity="0.8"/><circle cx="32" cy="32" r="7" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;

async function streamDownloadWithProgress(url, filename, onProgress) {
  onProgress(0);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const total = parseInt(res.headers.get("Content-Length") || "0", 10);

  if (!res.body) {
    const blob = await res.blob();
    onProgress(100);
    triggerBlobSave(blob, filename);
    return;
  }

  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  let fakePct = 5;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total > 0) {
      onProgress(Math.min(99, Math.round((received / total) * 100)));
    } else {
      fakePct = Math.min(95, fakePct + 6);
      onProgress(fakePct);
    }
  }

  onProgress(100);
  const blob = new Blob(chunks, { type: res.headers.get("Content-Type") || "image/jpeg" });
  triggerBlobSave(blob, filename);
}

function triggerBlobSave(blob, filename) {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filename || "photo.jpg";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
}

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
let onlyFavorites = false;
let current = 0;
let mediaStream = null;
let activeEventId = "";
let activeApiBase = "http://localhost:8000";
let toastTimer = null;

function showToast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2800);
}

function getFavKey() {
  return `mc_favs_${activeEventId || "default"}`;
}

function loadFavs() {
  try {
    return new Set(JSON.parse(localStorage.getItem(getFavKey()) || "[]"));
  } catch {
    return new Set();
  }
}

function saveFavs(set) {
  localStorage.setItem(getFavKey(), JSON.stringify([...set]));
  const fc = document.getElementById("favCount");
  if (fc) fc.textContent = set.size;
}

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

  if (floatingBar) {
    floatingBar.classList.toggle("hidden", n === 0);
    if (floatingCount) {
      floatingCount.textContent = `${n} ${n === 1 ? "photo" : "photos"} selected`;
    }
  }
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
  const favs = loadFavs();
  let filtered = displayedPhotos;
  if (onlyFavorites) {
    filtered = filtered.filter((p) => favs.has(p.id || p.name));
  }
  if (q) {
    filtered = filtered.filter((p) => (p.name || "").toLowerCase().includes(q));
  }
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
    img.decoding = "async";
    if (i < 6) {
      img.fetchPriority = "high";
    } else {
      img.loading = "lazy";
    }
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

    const favs = loadFavs();
    const photoKey = photo.id || photo.name;
    const favBtn = document.createElement("button");
    favBtn.type = "button";
    favBtn.className = "fav-btn" + (favs.has(photoKey) ? " active" : "");
    favBtn.textContent = favs.has(photoKey) ? "♥" : "♡";
    favBtn.setAttribute("aria-label", "Favorite photo");
    favBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const currentFavs = loadFavs();
      if (currentFavs.has(photoKey)) {
        currentFavs.delete(photoKey);
        favBtn.classList.remove("active");
        favBtn.textContent = "♡";
      } else {
        currentFavs.add(photoKey);
        favBtn.classList.add("active");
        favBtn.textContent = "♥";
      }
      saveFavs(currentFavs);
      if (onlyFavorites) applyFilters();
    });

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
    dlLink.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (item.querySelector(".photo-dl-overlay")) return;

      const dlOverlay = document.createElement("div");
      dlOverlay.className = "photo-dl-overlay";
      dlOverlay.innerHTML = `<div class="lens-spinner">${LENS_SVG}</div><div class="photo-dl-pct">0%</div>`;
      dlOverlay.addEventListener("click", (ev) => ev.stopPropagation());
      item.append(dlOverlay);

      const pctEl = dlOverlay.querySelector(".photo-dl-pct");
      try {
        await streamDownloadWithProgress(photo.download, photo.name || "photo.jpg", (pct) => {
          pctEl.textContent = `${pct}%`;
        });
        pctEl.textContent = "✓ Saved";
        setTimeout(() => dlOverlay.remove(), 900);
      } catch (err) {
        dlOverlay.remove();
        showToast(err.message || "Download failed");
      }
    });
    overlay.append(nameSpan, dlLink);

    item.append(img, check, favBtn, overlay);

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
  const previewSrc = p.preview || p.thumbnail;
  largeImg.src = previewSrc;
  if (p.download && p.download !== previewSrc) {
    const hiRes = new Image();
    hiRes.onload = () => {
      if (lightboxList[current] === p) largeImg.src = hiRes.src;
    };
    hiRes.src = p.download;
  }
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
lightboxDownload.onclick = () => {
  const p = lightboxList[current];
  showToast(`Downloading ${p ? p.name : "photo"}…`);
  lightboxDownload.textContent = "Starting download…";
  setTimeout(() => (lightboxDownload.textContent = "↓ Download Full Quality"), 2000);
};
lightbox.onclick = (e) => {
  if (e.target.id === "lightbox") lightbox.classList.remove("open");
};

document.addEventListener("keydown", (e) => {
  if (!lightbox.classList.contains("open")) return;
  if (e.key === "Escape") lightbox.classList.remove("open");
  if (e.key === "ArrowLeft") moveLightbox(-1);
  if (e.key === "ArrowRight") moveLightbox(1);
});

let touchStartX = 0;
lightbox.addEventListener("touchstart", (e) => {
  touchStartX = e.changedTouches[0].screenX;
}, { passive: true });
lightbox.addEventListener("touchend", (e) => {
  const dx = e.changedTouches[0].screenX - touchStartX;
  if (Math.abs(dx) > 45) moveLightbox(dx < 0 ? 1 : -1);
}, { passive: true });

selectBtn.onclick = () => {
  const boxes = [...gallery.querySelectorAll("input")];
  const all = boxes.length && boxes.every((x) => x.checked);
  boxes.forEach((x) => (x.checked = !all));
  updateSelectionUI();
};

async function downloadSelectedFiles() {
  const files = chosen();
  if (!files.length) return;
  downloadBtn.disabled = true;
  if (floatingDownloadBtn) floatingDownloadBtn.disabled = true;

  if (multiDlOverlay) {
    multiDlOverlay.classList.remove("hidden");
    multiDlTitle.textContent = `Downloading ${files.length} photo${files.length === 1 ? "" : "s"}…`;
    multiDlFill.style.width = "0%";
    multiDlPct.textContent = "0%";
  }

  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (multiDlSub) multiDlSub.textContent = `Photo ${i + 1} of ${files.length}: ${file.name}`;
      await streamDownloadWithProgress(file.url, file.name || "photo.jpg", (filePct) => {
        const overall = Math.round(((i + filePct / 100) / files.length) * 100);
        if (multiDlFill) multiDlFill.style.width = `${overall}%`;
        if (multiDlPct) multiDlPct.textContent = `${overall}%`;
      });
    }
    if (multiDlSub) multiDlSub.textContent = "All photos saved!";
    setTimeout(() => multiDlOverlay && multiDlOverlay.classList.add("hidden"), 700);
  } catch (err) {
    if (multiDlOverlay) multiDlOverlay.classList.add("hidden");
    showToast(err.message || "Download failed");
  } finally {
    if (floatingDownloadBtn) floatingDownloadBtn.disabled = false;
    updateSelectionUI();
  }
}

downloadBtn.onclick = downloadSelectedFiles;
if (floatingDownloadBtn) floatingDownloadBtn.onclick = downloadSelectedFiles;
if (floatingClearBtn) {
  floatingClearBtn.onclick = () => {
    gallery.querySelectorAll("input:checked").forEach((x) => (x.checked = false));
    updateSelectionUI();
  };
}

if (favFilterBtn) {
  favFilterBtn.onclick = () => {
    onlyFavorites = !onlyFavorites;
    favFilterBtn.classList.toggle("fav-filter-active", onlyFavorites);
    applyFilters();
  };
}

window.addEventListener("scroll", () => {
  if (backTopBtn) backTopBtn.classList.toggle("hidden", window.scrollY < 450);
}, { passive: true });
if (backTopBtn) {
  backTopBtn.onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });
}

searchInput.addEventListener("input", applyFilters);

clearFaceFilterBtn.onclick = () => {
  isFaceFiltered = false;
  displayedPhotos = allPhotos;
  applyFilters();
};

refreshBtn.onclick = () => {
  showToast("Checking Google Drive for new photos…");
  loadGallery(true);
};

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
    const cacheKey = `mc_photos_${activeEventId}`;
    let hasCached = false;
    if (!forceRefresh) {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
        if (cached && Array.isArray(cached.photos) && cached.photos.length) {
          hasCached = true;
          if (cached.eventName) document.getElementById("eventName").textContent = cached.eventName;
          allPhotos = cached.photos;
          displayedPhotos = allPhotos;
          applyFilters();
        }
      } catch {}
    }

    if (!hasCached) {
      countEl.textContent = "Loading photos from Google Drive…";
      showSkeletons(6);
    }

    const slowTimer = setTimeout(() => {
      if (!hasCached) {
        countEl.textContent = "Waking up gallery server… (takes ~20s if idle)";
      }
    }, 3500);

    try {
      fetch(`${activeApiBase}/api/events/${activeEventId}/public/`)
        .then((r) => (r.ok ? r.json() : null))
        .then((ev) => {
          if (ev && ev.name) {
            document.getElementById("eventName").textContent = ev.name;
            try {
              const c = JSON.parse(localStorage.getItem(cacheKey) || "{}");
              localStorage.setItem(cacheKey, JSON.stringify({ ...c, eventName: ev.name }));
            } catch {}
          }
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

      clearTimeout(slowTimer);
      allPhotos = items.map((p) => ({
        id: p.drive_file_id,
        name: p.name,
        thumbnail: p.thumbnail_url,
        preview: p.preview_url || p.thumbnail_url,
        download: p.download_url,
      }));
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({
            eventName: document.getElementById("eventName").textContent,
            photos: allPhotos,
          })
        );
      } catch {}
      saveFavs(loadFavs());
      isFaceFiltered = false;
      displayedPhotos = allPhotos;
      applyFilters();
      return;
    } catch (err) {
      clearTimeout(slowTimer);
      if (!hasCached) {
        countEl.textContent = "Could not load photos";
        gallery.innerHTML = `<div class="empty"><strong>Could not connect to backend API.</strong><br>${err.message}<br>Make sure Django is running at <code>${activeApiBase}</code>.</div>`;
      }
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
