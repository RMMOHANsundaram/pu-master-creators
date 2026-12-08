const cfg = window.GALLERY_CONFIG || {};
const API = (cfg.apiBase || "http://localhost:8000").replace(/\/$/, "");
const FRONTEND_BASE = window.location.origin;

const authSection = document.getElementById("authSection");
const dashSection = document.getElementById("dashSection");
const userBar = document.getElementById("userBar");
const userLabel = document.getElementById("userLabel");

const tabLogin = document.getElementById("tabLogin");
const tabRegister = document.getElementById("tabRegister");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const authMsg = document.getElementById("authMsg");

const driveBadge = document.getElementById("driveBadge");
const driveClientId = document.getElementById("driveClientId");
const driveClientSecret = document.getElementById("driveClientSecret");
const driveMsg = document.getElementById("driveMsg");
const eventMsg = document.getElementById("eventMsg");
const eventsList = document.getElementById("eventsList");

function getToken() {
  return localStorage.getItem("pu_access_token") || "";
}
function setSession(data) {
  localStorage.setItem("pu_access_token", data.access);
  if (data.refresh) localStorage.setItem("pu_refresh_token", data.refresh);
  if (data.user) localStorage.setItem("pu_user", JSON.stringify(data.user));
}
function clearSession() {
  localStorage.removeItem("pu_access_token");
  localStorage.removeItem("pu_refresh_token");
  localStorage.removeItem("pu_user");
}

function showMsg(el, text, ok = true) {
  el.textContent = text;
  el.className = "msg " + (ok ? "ok" : "err");
}

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 65000);
  let res;
  try {
    res = await fetch(`${API}${path}`, { ...options, headers, signal: controller.signal });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") {
      throw new Error("Server took too long to wake up. Please click again.");
    }
    throw new Error("Cannot reach server. Check your internet and try again.");
  }
  clearTimeout(timer);

  const isAuthEndpoint = path.startsWith("/api/auth/login") || path.startsWith("/api/auth/register");
  if (res.status === 401 && !isAuthEndpoint) {
    clearSession();
    showAuth();
    throw new Error("Session expired. Please sign in again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errText = data.error || data.detail || JSON.stringify(data) || `Error ${res.status}`;
    throw new Error(errText);
  }
  return data;
}

function showAuth() {
  authSection.classList.remove("hidden");
  dashSection.classList.add("hidden");
  userBar.classList.add("hidden");
}

function showDash() {
  authSection.classList.add("hidden");
  dashSection.classList.remove("hidden");
  userBar.classList.remove("hidden");
  const user = JSON.parse(localStorage.getItem("pu_user") || "{}");
  userLabel.textContent = user.username ? `Signed in as ${user.username}` : "";
  loadDriveStatus();
  loadEvents();
}

tabLogin.onclick = () => {
  tabLogin.classList.add("active");
  tabRegister.classList.remove("active");
  loginForm.classList.remove("hidden");
  registerForm.classList.add("hidden");
  authMsg.textContent = "";
};

tabRegister.onclick = () => {
  tabRegister.classList.add("active");
  tabLogin.classList.remove("active");
  registerForm.classList.remove("hidden");
  loginForm.classList.add("hidden");
  authMsg.textContent = "";
};

loginForm.onsubmit = async (e) => {
  e.preventDefault();
  const btn = loginForm.querySelector("button[type='submit']");
  const oldText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Signing in…";
  showMsg(authMsg, "Signing in… (if the free server was asleep, this may take ~30s)", true);
  try {
    const data = await apiFetch("/api/auth/login/", {
      method: "POST",
      body: JSON.stringify({
        username: document.getElementById("loginUser").value.trim(),
        password: document.getElementById("loginPass").value,
      }),
    });
    authMsg.textContent = "";
    setSession(data);
    showDash();
  } catch (err) {
    showMsg(authMsg, err.message, false);
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
};

registerForm.onsubmit = async (e) => {
  e.preventDefault();
  const btn = registerForm.querySelector("button[type='submit']");
  const oldText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Creating account…";
  showMsg(authMsg, "Creating account… (if the free server was asleep, this may take ~30s)", true);
  try {
    const data = await apiFetch("/api/auth/register/", {
      method: "POST",
      body: JSON.stringify({
        username: document.getElementById("regUser").value.trim(),
        email: document.getElementById("regEmail").value.trim(),
        password: document.getElementById("regPass").value,
      }),
    });
    authMsg.textContent = "";
    setSession(data);
    showDash();
  } catch (err) {
    showMsg(authMsg, err.message, false);
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
};

document.getElementById("logoutBtn").onclick = () => {
  clearSession();
  showAuth();
};

async function loadDriveStatus() {
  try {
    const creds = await apiFetch("/api/drive/credentials/");
    if (creds.client_id) driveClientId.value = creds.client_id;
    const status = await apiFetch("/api/drive/status/");
    if (status.connected) {
      const email = status.user?.emailAddress || creds.connected_email || "Connected";
      driveBadge.textContent = `Connected: ${email}`;
      driveBadge.className = "badge-ok";
    } else {
      driveBadge.textContent = "Not Connected";
      driveBadge.className = "badge-warn";
    }
  } catch (err) {
    driveBadge.textContent = "Not Connected";
    driveBadge.className = "badge-warn";
  }
}

document.getElementById("saveCredsBtn").onclick = async () => {
  try {
    await apiFetch("/api/drive/credentials/", {
      method: "POST",
      body: JSON.stringify({
        client_id: driveClientId.value.trim(),
        client_secret: driveClientSecret.value.trim(),
      }),
    });
    showMsg(driveMsg, "Credentials saved securely.", true);
  } catch (err) {
    showMsg(driveMsg, err.message, false);
  }
};

document.getElementById("connectDriveBtn").onclick = async () => {
  try {
    const data = await apiFetch("/api/drive/oauth/start/");
    window.open(data.auth_url, "_blank", "width=540,height=680");
    showMsg(driveMsg, "Complete Google sign-in in the popup window, then click Refresh Status.", true);
  } catch (err) {
    showMsg(driveMsg, err.message, false);
  }
};

window.addEventListener("message", (e) => {
  if (e.data && e.data.driveConnected) {
    loadDriveStatus();
    showMsg(driveMsg, `Google Drive connected (${e.data.email || "ready"})!`, true);
  }
});

document.getElementById("checkDriveBtn").onclick = loadDriveStatus;

document.getElementById("loadFoldersBtn").onclick = async () => {
  try {
    const data = await apiFetch("/api/drive/folders/");
    const sel = document.getElementById("folderSelect");
    sel.innerHTML = '<option value="">-- Choose folder --</option>';
    (data.folders || []).forEach((f) => {
      const opt = document.createElement("option");
      opt.value = f.id;
      opt.textContent = f.name;
      sel.append(opt);
    });
    sel.onchange = () => {
      if (sel.value) document.getElementById("evFolder").value = sel.value;
    };
    document.getElementById("folderPicker").classList.remove("hidden");
  } catch (err) {
    showMsg(eventMsg, err.message, false);
  }
};

document.getElementById("createEventForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const ev = await apiFetch("/api/events/", {
      method: "POST",
      body: JSON.stringify({
        name: document.getElementById("evName").value.trim(),
        date: document.getElementById("evDate").value,
        drive_folder_id: document.getElementById("evFolder").value.trim(),
        description: document.getElementById("evDesc").value.trim(),
      }),
    });
    document.getElementById("createEventForm").reset();
    showMsg(eventMsg, `Event "${ev.name}" created! Click "Generate QR Scanner" below.`, true);
    loadEvents();
  } catch (err) {
    showMsg(eventMsg, err.message, false);
  }
};

async function loadEvents() {
  try {
    const data = await apiFetch("/api/events/");
    const items = data.results || data || [];
    if (!items.length) {
      eventsList.innerHTML = '<p style="color:var(--muted);font-size:13px;">No events yet. Create your first event above.</p>';
      return;
    }
    eventsList.innerHTML = "";
    items.forEach((ev) => {
      const card = document.createElement("div");
      card.className = "event-item";
      const qrHtml = ev.qr_code_image
        ? `
          <div class="qr-preview">
            <img src="${ev.qr_code_image}" alt="Event QR Scanner">
            <div>
              <div style="font-size:12px;margin-bottom:8px;">Scan to open only this event's photos:</div>
              <div style="font-size:11px;word-break:break-all;margin-bottom:10px;"><a href="${ev.qr_code_url}" target="_blank">${ev.qr_code_url}</a></div>
              <div class="row-actions">
                <a class="btn btn-primary" href="${ev.qr_code_image}" download="scanner-${ev.id}.png">↓ Download QR</a>
                <button class="btn btn-secondary" data-print-qr="${ev.id}" data-ev-name="${ev.name.replace(/"/g, "&quot;")}" data-ev-date="${ev.date}" data-qr-img="${ev.qr_code_image}" type="button">🖨 Print QR Card</button>
                <button class="btn btn-secondary" data-copy-url="${ev.qr_code_url}" type="button">Copy Link</button>
              </div>
            </div>
          </div>
        `
        : "";
      card.innerHTML = `
        <div style="flex:1;min-width:240px;">
          <strong>${ev.name}</strong>
          <div class="event-meta">Date: ${ev.date} &bull; Drive Folder: <code>${ev.drive_folder_id || "none"}</code></div>
          <div id="qr-${ev.id}">${qrHtml}</div>
        </div>
        <div class="row-actions">
          <button class="btn btn-accent" data-qr="${ev.id}" type="button">${ev.qr_code_image ? "Regenerate QR" : "Generate QR Scanner"}</button>
          <button class="btn btn-secondary" data-edit="${ev.id}" data-name="${ev.name.replace(/"/g, "&quot;")}" type="button">✎ Edit Name</button>
          <button class="btn btn-secondary" data-sync="${ev.id}" type="button">↻ Sync Photos</button>
          <a class="btn btn-secondary" href="${FRONTEND_BASE}/?event=${ev.id}" target="_blank">Open Gallery</a>
          <button class="btn btn-danger" data-del="${ev.id}" type="button">Archive</button>
        </div>
      `;
      eventsList.append(card);
    });

    eventsList.querySelectorAll("[data-qr]").forEach((btn) => {
      btn.onclick = () => generateQR(btn.dataset.qr);
    });
    eventsList.querySelectorAll("[data-edit]").forEach((btn) => {
      btn.onclick = () => editEventName(btn.dataset.edit, btn.dataset.name);
    });
    eventsList.querySelectorAll("[data-sync]").forEach((btn) => {
      btn.onclick = () => syncEvent(btn.dataset.sync, btn);
    });
    eventsList.querySelectorAll("[data-del]").forEach((btn) => {
      btn.onclick = () => archiveEvent(btn.dataset.del);
    });
    wireQrHelpers(eventsList);
  } catch (err) {
    eventsList.innerHTML = `<p class="msg err">${err.message}</p>`;
  }
}

async function generateQR(eventId) {
  const box = document.getElementById(`qr-${eventId}`);
  box.innerHTML = '<span style="font-size:12px;color:var(--muted);">Generating QR…</span>';
  try {
    const data = await apiFetch(`/api/events/${eventId}/qr-code/`, {
      method: "POST",
      body: JSON.stringify({ frontend_url: FRONTEND_BASE }),
    });
    box.innerHTML = `
      <div class="qr-preview">
        <img src="${data.qr_code_image}" alt="Event QR Scanner">
        <div>
          <div style="font-size:12px;margin-bottom:8px;">Scan to open only this event's photos:</div>
          <div style="font-size:11px;word-break:break-all;margin-bottom:10px;"><a href="${data.gallery_url}" target="_blank">${data.gallery_url}</a></div>
          <div class="row-actions">
            <a class="btn btn-primary" href="${data.qr_code_image}" download="scanner-${eventId}.png">↓ Download QR</a>
            <button class="btn btn-secondary" data-print-qr="${eventId}" data-ev-name="${(data.event_name || "Event Gallery").replace(/"/g, "&quot;")}" data-ev-date="" data-qr-img="${data.qr_code_image}" type="button">🖨 Print QR Card</button>
            <button class="btn btn-secondary" data-copy-url="${data.gallery_url}" type="button">Copy Link</button>
          </div>
        </div>
      </div>
    `;
    wireQrHelpers(box);
  } catch (err) {
    box.innerHTML = `<p class="msg err">${err.message}</p>`;
  }
}

function wireQrHelpers(root) {
  root.querySelectorAll("[data-copy-url]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyUrl);
        const old = btn.textContent;
        btn.textContent = "✓ Copied!";
        setTimeout(() => (btn.textContent = old), 1800);
      } catch {
        prompt("Copy gallery link:", btn.dataset.copyUrl);
      }
    };
  });
  root.querySelectorAll("[data-print-qr]").forEach((btn) => {
    btn.onclick = () => {
      const win = window.open("", "_blank", "width=520,height=680");
      if (!win) return;
      win.document.write(`<!doctype html><html><head><title>${btn.dataset.evName} - QR Card</title>
        <style>body{font-family:Georgia,serif;text-align:center;padding:40px;background:#faf8f4;color:#25221f;}
        .card{border:2px solid #a77b52;padding:36px;border-radius:12px;background:#fff;max-width:380px;margin:auto;}
        .brand{font-family:Arial,sans-serif;font-size:11px;letter-spacing:2.5px;color:#a77b52;font-weight:700;}
        h1{font-size:28px;margin:12px 0 6px;font-weight:400;}
        .date{font-family:Arial,sans-serif;font-size:13px;color:#827b73;margin-bottom:20px;}
        img{width:230px;height:230px;margin:10px 0;}
        p{font-family:Arial,sans-serif;font-size:13px;color:#555;line-height:1.5;}
        @media print{body{background:#fff;padding:0;}.no-print{display:none;}}</style></head>
        <body><div class="card">
          <div class="brand">MASTERS CREATORS</div>
          <h1>${btn.dataset.evName}</h1>
          <div class="date">${btn.dataset.evDate || "Event Photo Gallery"}</div>
          <img src="${btn.dataset.qrImg}" alt="Event QR Code">
          <p>Scan this QR code with your phone camera to view photos, find yourself with <strong>Face Scan</strong>, and download memories.</p>
          <button class="no-print" onclick="window.print()" style="margin-top:14px;padding:10px 20px;background:#25221f;color:#fff;border:0;border-radius:4px;cursor:pointer;">Print / Save PDF</button>
        </div></body></html>`);
      win.document.close();
    };
  });
}

async function syncEvent(eventId, btn) {
  const old = btn.textContent;
  btn.textContent = "Syncing…";
  btn.disabled = true;
  try {
    const res = await apiFetch(`/api/events/${eventId}/sync/`, { method: "POST" });
    alert(res.message || "Synced!");
  } catch (err) {
    alert(err.message);
  } finally {
    btn.textContent = old;
    btn.disabled = false;
  }
}

async function editEventName(eventId, currentName) {
  const newName = prompt("Enter new event name:", currentName || "");
  if (!newName || newName.trim() === currentName) return;
  try {
    await apiFetch(`/api/events/${eventId}/`, {
      method: "PATCH",
      body: JSON.stringify({ name: newName.trim() }),
    });
    loadEvents();
  } catch (err) {
    alert(err.message);
  }
}

async function archiveEvent(eventId) {
  if (!confirm("Archive this event? Guests will no longer see it.")) return;
  try {
    await apiFetch(`/api/events/${eventId}/`, { method: "DELETE" });
    loadEvents();
  } catch (err) {
    alert(err.message);
  }
}

// Pre-warm Render server immediately when studio.html opens
fetch(`${API}/`).catch(() => {});

document.getElementById("evDate").valueAsDate = new Date();
if (getToken()) showDash();
else showAuth();
