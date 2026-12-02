"use strict";

/* =========================================================
   AquaTrack – script.js
   Sections:
   1 Constants          5 Dialog & toast        9 Verification actions
   2 Sample data        6 Rendering helpers     10 Purifier actions
   3 Data access layer  7 Page renderers        11 Navigation
   4 Small helpers      8 Request actions       12 Events & start-up

   SUPABASE LATER: only section 3 (loadData / saveData / resetData)
   talks to storage. Replace those with Supabase calls and the rest of
   the app keeps working with the same PURIFIER / REPLACEMENT_REQUEST /
   PROFILES shaped objects.
   ========================================================= */

/* ---------- 1. Constants ---------- */
const STORAGE_KEY = "aquatrack_data_v1";
const USER_KEY = "aquatrack_current_user";
const URGENT_AFTER_HOURS = 24;       // open requests older than this are highlighted
const DEFAULT_USER_ID = "u2";

const STATUS_LABELS = {
  ready: "Ready to use",
  needs_replacement: "Needs replacement",
  awaiting_verification: "Awaiting verification",
  verified: "Verified",
  rejected: "Rejected"
};
const BADGE_CLASS = {
  ready: "badge-ready",
  needs_replacement: "badge-needs",
  awaiting_verification: "badge-awaiting",
  verified: "badge-verified",
  rejected: "badge-rejected"
};
// A request is "open" until a verifier approves it. Rejected requests stay open.
const OPEN_STATUSES = ["needs_replacement", "awaiting_verification", "rejected"];

const ROLE_LABELS = { user: "Facility user", staff: "Maintenance staff", verifier: "Verifier" };

const PAGES = {
  dashboard:    { title: "Dashboard", description: "Overview of purifier maintenance across all facilities." },
  purifiers:    { title: "Purifiers", description: "Every registered purifier and its current status." },
  requests:     { title: "Replacement Requests", description: "Report an empty bottle and record replacements." },
  verification: { title: "Verification", description: "Check completed replacements and approve or reject them." },
  history:      { title: "History & Reports", description: "Completed and rejected requests with maintenance statistics." }
};

// The whole app's data lives in this one object (mirrors the future database tables)
let state = { profiles: [], purifiers: [], requests: [], activity: [] };
let currentUserId = DEFAULT_USER_ID;
let dialogConfirmHandler = null;

/* ---------- 2. Sample data ---------- */

// Returns an ISO timestamp for "h hours before now" so sample data always looks recent
function hoursAgo(h) {
  return new Date(Date.now() - h * 3600000).toISOString();
}

// Builds the next ID, e.g. makeNextId("REQ-", requests, 0, 1001) -> "REQ-1011"
function makeNextId(prefix, list, pad, start) {
  const numbers = list.map(item => parseInt(item.id.slice(prefix.length), 10));
  const max = numbers.length ? Math.max(...numbers) : start - 1;
  return prefix + String(max + 1).padStart(pad, "0");
}

function makeActivity(at, tone, text, requestId) {
  return { id: "ACT-" + Math.random().toString(36).slice(2, 8), at, tone, text, request_id: requestId };
}

function createSeedData() {
  const profiles = [
    { id: "u1", full_name: "Dana Whitfield", role: "user" },
    { id: "u2", full_name: "Marcus Lee", role: "staff" },
    { id: "u3", full_name: "Priya Nair", role: "staff" },
    { id: "u4", full_name: "Helen Ortiz", role: "verifier" }
  ];

  // [id, name, facility, location, status, days since last replacement]
  const purifiers = [
    ["PUR-001", "Library Purifier",        "Westbrook High School",  "Library, ground floor",       "ready", 40],
    ["PUR-002", "Hallway Purifier",        "Westbrook High School",  "Second-floor hallway",        "needs_replacement", 21],
    ["PUR-003", "Reception Purifier",      "Riverside Sports Center", "Main reception",             "ready", 30],
    ["PUR-004", "Gym Entrance Purifier",   "Riverside Sports Center", "Gym entrance",               "awaiting_verification", 18],
    ["PUR-005", "Counter Purifier",        "Pixel Point Internet Cafe", "Front counter",            "needs_replacement", 25],
    ["PUR-006", "Gaming Zone Purifier",    "Pixel Point Internet Cafe", "Gaming zone, back wall",   "ready", 15],
    ["PUR-007", "Break Room Purifier",     "Harbor Office Park",     "Third-floor break room",      "awaiting_verification", 20],
    ["PUR-008", "Cafeteria Purifier",      "Westbrook High School",  "Cafeteria, east wall",        "ready", 12],
    ["PUR-009", "Lobby Purifier",          "Harbor Office Park",     "Ground-floor lobby",          "needs_replacement", 28],
    ["PUR-010", "Staff Room Purifier",     "Westbrook High School",  "Staff room",                  "ready", 9]
  ].map(([id, name, facility, location, status, days]) => ({
    id, name, facility, location, status, last_replacement_at: hoursAgo(days * 24)
  }));

  const requests = [];
  const nextId = () => makeNextId("REQ-", requests, 0, 1001);
  const blank = { replaced_by: null, replaced_at: null, replacement_notes: null,
                  verified_by: null, verified_at: null, verification_notes: null };

  // Finished requests (these also set the purifier's last replacement date)
  function addCompleted(purifierId, reporter, daysAgo, hoursToReplace, hoursToVerify, replacer, description) {
    const replacedH = daysAgo * 24 - hoursToReplace;
    const verifiedH = replacedH - hoursToVerify;
    requests.push({
      id: nextId(), purifier_id: purifierId, reported_by: reporter,
      reported_at: hoursAgo(daysAgo * 24), description, status: "verified",
      replaced_by: replacer, replaced_at: hoursAgo(replacedH),
      replacement_notes: "New bottle fitted and tap tested.",
      verified_by: "u4", verified_at: hoursAgo(verifiedH), verification_notes: "Checked on site."
    });
    purifiers.find(p => p.id === purifierId).last_replacement_at = hoursAgo(replacedH);
  }
  addCompleted("PUR-001", "u1", 12, 3, 2, "u2", "Bottle empty during exam week.");
  addCompleted("PUR-003", "u1", 9, 5, 4, "u3", "Water stopped flowing at reception.");
  addCompleted("PUR-006", "u1", 6, 2, 3, "u2", "Bottle nearly empty.");
  addCompleted("PUR-008", "u1", 4, 8, 1, "u3", "Cafeteria queue complained about no water.");
  addCompleted("PUR-010", "u1", 2, 4, 6, "u2", "");

  // Outstanding requests in different stages
  requests.push({ id: nextId(), purifier_id: "PUR-002", reported_by: "u1", reported_at: hoursAgo(30),
    description: "Hallway purifier is dispensing slowly. Bottle looks almost empty.",
    status: "needs_replacement", ...blank });
  requests.push({ id: nextId(), purifier_id: "PUR-004", reported_by: "u1", reported_at: hoursAgo(6),
    description: "Bottle empty before the evening league games.",
    status: "awaiting_verification", ...blank,
    replaced_by: "u3", replaced_at: hoursAgo(2), replacement_notes: "Fitted a new 19 L bottle and flushed the tap." });
  requests.push({ id: nextId(), purifier_id: "PUR-005", reported_by: "u1", reported_at: hoursAgo(2),
    description: "Customers say the counter purifier is empty.",
    status: "needs_replacement", ...blank });
  requests.push({ id: nextId(), purifier_id: "PUR-007", reported_by: "u1", reported_at: hoursAgo(10),
    description: "", status: "awaiting_verification", ...blank,
    replaced_by: "u2", replaced_at: hoursAgo(1), replacement_notes: "Swapped bottle, cleaned the drip tray." });
  requests.push({ id: nextId(), purifier_id: "PUR-009", reported_by: "u1", reported_at: hoursAgo(28),
    description: "Lobby purifier has no water.", status: "rejected", ...blank,
    replaced_by: "u3", replaced_at: hoursAgo(20),
    replacement_notes: "Replaced with a new bottle.",
    verified_by: "u4", verified_at: hoursAgo(18),
    verification_notes: "Bottle seal was not pierced, so no water flows. Please refit." });

  // Build the activity feed from the requests above
  const personName = id => profiles.find(p => p.id === id).full_name;
  const purifierLabel = id => { const p = purifiers.find(x => x.id === id); return `${p.id} (${p.name})`; };
  const activity = [];
  requests.forEach(r => {
    activity.push(makeActivity(r.reported_at, "amber", `${personName(r.reported_by)} reported ${purifierLabel(r.purifier_id)} as needing a new bottle`, r.id));
    if (r.replaced_at) activity.push(makeActivity(r.replaced_at, "blue", `${personName(r.replaced_by)} replaced the bottle on ${purifierLabel(r.purifier_id)}`, r.id));
    if (r.status === "verified") activity.push(makeActivity(r.verified_at, "green", `${personName(r.verified_by)} approved the replacement on ${purifierLabel(r.purifier_id)}`, r.id));
    if (r.status === "rejected") activity.push(makeActivity(r.verified_at, "red", `${personName(r.verified_by)} rejected the replacement on ${purifierLabel(r.purifier_id)}`, r.id));
  });
  activity.sort((a, b) => new Date(b.at) - new Date(a.at));

  return { profiles, purifiers, requests, activity };
}

/* ---------- 3. Data access layer (swap for Supabase later) ---------- */
function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && Array.isArray(saved.purifiers) && Array.isArray(saved.requests)) return saved;
    }
  } catch (error) {
    console.warn("Could not read saved data, using sample data.", error);
  }
  return null;
}

function saveData() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    localStorage.setItem(USER_KEY, currentUserId);
  } catch (error) {
    console.warn("Could not save data.", error);
  }
}

function resetData() {
  state = createSeedData();
  currentUserId = DEFAULT_USER_ID;
  commit();
}

// Save and redraw everything. Call this after any change to `state`.
function commit() {
  saveData();
  renderAll();
}

/* ---------- 4. Small helpers ---------- */
const $ = (selector, root = document) => root.querySelector(selector);

// Escape text before putting it in HTML so user input can never inject markup
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function icon(name) {
  return `<svg class="icon"><use href="#i-${name}"></use></svg>`;
}

function nowIso() { return new Date().toISOString(); }

function formatDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function formatDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function timeAgo(iso) {
  const minutes = Math.round((Date.now() - new Date(iso)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} d ago`;
}

function formatDuration(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  if (hours < 24) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} d`;
}

function initials(fullName) {
  return fullName.split(" ").slice(0, 2).map(part => part[0]).join("").toUpperCase();
}

const getPurifier = id => state.purifiers.find(p => p.id === id);
const getProfile = id => state.profiles.find(p => p.id === id);
const profileName = id => (getProfile(id) ? getProfile(id).full_name : "—");
const currentUser = () => getProfile(currentUserId);
const getRequest = id => state.requests.find(r => r.id === id);
const isOpen = request => OPEN_STATUSES.includes(request.status);
const getOpenRequestForPurifier = purifierId =>
  state.requests.find(r => r.purifier_id === purifierId && isOpen(r));

// Simulated permissions (real enforcement comes with Supabase later)
const canReplace = () => currentUser().role === "staff";
const canVerify = () => currentUser().role === "verifier";

function requireRole(isAllowed, message) {
  if (!isAllowed) showToast(message, "error");
  return isAllowed;
}

function addActivity(tone, text, requestId) {
  state.activity.unshift(makeActivity(nowIso(), tone, text, requestId));
}

function badge(status) {
  return `<span class="badge ${BADGE_CLASS[status]}">${STATUS_LABELS[status]}</span>`;
}

/* ---------- 5. Dialog & toast ---------- */
function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = icon(type === "error" ? "alert" : "check") + `<span>${esc(message)}</span>`;
  $("#toast-stack").appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

// Opens the shared dialog. onConfirm may return false to keep the dialog open (e.g. validation failed).
function openDialog({ title, body, confirmText = null, confirmClass = "btn-primary", onConfirm = null }) {
  $("#dialog-content").innerHTML = `
    <div class="dialog-head">
      <h2>${esc(title)}</h2>
      <button class="icon-btn" type="button" data-dialog-close aria-label="Close">${icon("x")}</button>
    </div>
    <div class="dialog-body">${body}</div>
    <div class="dialog-actions">
      <button class="btn btn-secondary" type="button" data-dialog-close>${confirmText ? "Cancel" : "Close"}</button>
      ${confirmText ? `<button class="btn ${confirmClass}" type="button" id="dialog-confirm">${esc(confirmText)}</button>` : ""}
    </div>`;
  dialogConfirmHandler = onConfirm;
  const dialog = $("#app-dialog");
  if (!dialog.open) dialog.showModal();
  const firstField = $("input, textarea, select", $("#dialog-content"));
  if (firstField) firstField.focus();
}

function closeDialog() {
  $("#app-dialog").close();
  dialogConfirmHandler = null;
}

// Shows or clears the red error text under a form field
function setFieldError(input, message) {
  input.closest(".field").querySelector(".field-error").textContent = message || "";
  input.classList.toggle("invalid", Boolean(message));
}

/* ---------- 6. Rendering helpers ---------- */
function emptyHtml(message) {
  return `<div class="empty">${esc(message)}</div>`;
}

function statCardHtml({ label, value, iconName, tone }) {
  return `
    <div class="stat-card tone-${tone}">
      <span class="stat-icon">${icon(iconName)}</span>
      <div><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div></div>
    </div>`;
}

// The most relevant timestamp for a request, depending on where it is in the workflow
function latestEvent(request) {
  if (request.status === "verified") return { label: "Verified", iso: request.verified_at, by: request.verified_by };
  if (request.status === "rejected") return { label: "Rejected", iso: request.verified_at, by: request.verified_by };
  if (request.status === "awaiting_verification") return { label: "Replaced", iso: request.replaced_at, by: request.replaced_by };
  return { label: "Reported", iso: request.reported_at, by: request.reported_by };
}

function isUrgent(request) {
  const hoursOpen = (Date.now() - new Date(request.reported_at)) / 3600000;
  return request.status !== "awaiting_verification" && isOpen(request) && hoursOpen > URGENT_AFTER_HOURS;
}

// One row used in the dashboard lists and the requests page
function requestItemHtml(request, { highlightUrgent = false, showDetails = false, actionHtml = "" } = {}) {
  const purifier = getPurifier(request.purifier_id);
  const event = latestEvent(request);
  let details = "";
  if (showDetails) {
    if (request.description) details += `<div class="list-item-meta">${esc(request.description)}</div>`;
    if (request.status === "rejected") {
      details += `<div class="list-item-meta">Rejected: ${esc(request.verification_notes)}</div>`;
    }
  }
  return `
    <div class="list-item ${highlightUrgent && isUrgent(request) ? "urgent" : ""}">
      <div class="list-item-main">
        <div class="list-item-title">${esc(request.id)} · ${esc(purifier.name)}</div>
        <div class="list-item-meta">${esc(purifier.facility)} – ${esc(purifier.location)}</div>
        <div class="list-item-meta" title="${timeAgo(event.iso)}">${event.label} ${formatDateTime(event.iso)} by ${esc(profileName(event.by))}</div>
        ${details}
      </div>
      <div class="list-item-side">${badge(request.status)}${actionHtml}</div>
    </div>`;
}

// Fills a <select> with an "All" option plus the given options, keeping the current choice
function fillSelect(selector, options, allLabel) {
  const select = $(selector);
  const previous = select.value;
  select.innerHTML = `<option value="all">${esc(allLabel)}</option>` +
    options.map(o => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
  select.value = options.some(o => o.value === previous) ? previous : "all";
}

function facilityOptions() {
  const names = [...new Set(state.purifiers.map(p => p.facility))].sort();
  return names.map(name => ({ value: name, label: name }));
}

/* ---------- 7. Page renderers ---------- */
function renderAll() {
  renderCurrentUser();
  renderBadges();
  renderDashboard();
  renderPurifiers();
  renderRequestForm();
  renderRequestList();
  renderVerification();
  renderHistory();
}

function renderCurrentUser() {
  const user = currentUser();
  $("#profile-avatar").textContent = initials(user.full_name);
  $("#profile-name").textContent = user.full_name;
  $("#profile-role").textContent = ROLE_LABELS[user.role];
  $("#header-user-name").textContent = user.full_name;
  $("#header-user-role").textContent = ROLE_LABELS[user.role];
  $("#request-reporter-name").textContent = user.full_name;
  const switcher = $("#user-switcher");
  switcher.innerHTML = state.profiles
    .map(p => `<option value="${p.id}">${esc(p.full_name)} – ${ROLE_LABELS[p.role]}</option>`).join("");
  switcher.value = currentUserId;
}

// Notification counts in the sidebar and the bell icon
function renderBadges() {
  const needsAttention = state.requests.filter(r => r.status === "needs_replacement" || r.status === "rejected").length;
  const awaiting = state.requests.filter(r => r.status === "awaiting_verification").length;
  setCountBadge("#nav-badge-requests", needsAttention);
  setCountBadge("#nav-badge-verification", awaiting);
  setCountBadge("#notification-count", needsAttention + awaiting);
}

function setCountBadge(selector, count) {
  const element = $(selector);
  element.textContent = count;
  element.hidden = count === 0;
}

function renderDashboard() {
  const countStatus = status => state.purifiers.filter(p => p.status === status).length;
  $("#stats-grid").innerHTML = [
    { label: "Total Purifiers",       value: state.purifiers.length,              iconName: "purifier", tone: "blue" },
    { label: "Needs Replacement",     value: countStatus("needs_replacement"),     iconName: "alert",    tone: "amber" },
    { label: "Awaiting Verification", value: countStatus("awaiting_verification"), iconName: "shield",   tone: "violet" },
    { label: "Ready to Use",          value: countStatus("ready"),                 iconName: "check",    tone: "green" }
  ].map(statCardHtml).join("");

  const recent = [...state.requests].sort((a, b) => new Date(b.reported_at) - new Date(a.reported_at)).slice(0, 5);
  $("#recent-requests").innerHTML = recent.map(r => requestItemHtml(r)).join("") || emptyHtml("No requests yet.");

  const urgent = state.requests
    .filter(r => r.status === "needs_replacement" || r.status === "rejected")
    .sort((a, b) => new Date(a.reported_at) - new Date(b.reported_at))
    .slice(0, 5);
  $("#urgent-requests").innerHTML = urgent.map(r => requestItemHtml(r, { highlightUrgent: true, showDetails: true })).join("")
    || emptyHtml("Nothing outstanding. Every purifier has a bottle.");

  $("#activity-feed").innerHTML = state.activity.slice(0, 8).map(a => `
    <li>
      <span class="feed-dot dot-${a.tone}"></span>
      <span class="feed-text">${esc(a.text)}</span>
      <span class="feed-time">${timeAgo(a.at)}</span>
    </li>`).join("") || `<li>${emptyHtml("No activity yet.")}</li>`;
}

function renderPurifiers() {
  fillSelect("#purifier-facility-filter", facilityOptions(), "All facilities");

  const query = $("#purifier-search").value.trim().toLowerCase();
  const status = $("#purifier-status-filter").value;
  const facility = $("#purifier-facility-filter").value;

  const matches = state.purifiers.filter(p => {
    const text = `${p.id} ${p.name} ${p.location}`.toLowerCase();
    return text.includes(query)
      && (status === "all" || p.status === status)
      && (facility === "all" || p.facility === facility);
  });

  $("#purifier-table-body").innerHTML = matches.map(p => `
    <tr>
      <td class="id-cell">${esc(p.id)}</td>
      <td>${esc(p.name)}</td>
      <td>${esc(p.facility)}</td>
      <td>${esc(p.location)}</td>
      <td>${badge(p.status)}</td>
      <td>${formatDate(p.last_replacement_at)}</td>
      <td class="row-actions">
        ${p.status === "ready" ? `<button class="btn btn-secondary btn-sm" data-action="report-for" data-id="${p.id}">Report</button>` : ""}
        <button class="btn btn-secondary btn-sm" data-action="view-purifier" data-id="${p.id}">View</button>
      </td>
    </tr>`).join("");
  $("#purifier-empty").hidden = matches.length > 0;
}

function renderRequestForm() {
  const select = $("#request-purifier");
  const previous = select.value;
  select.innerHTML = `<option value="">Select a purifier…</option>` + state.purifiers.map(p => {
    const open = getOpenRequestForPurifier(p.id);
    return `<option value="${p.id}" ${open ? "disabled" : ""}>${esc(p.id)} – ${esc(p.name)} (${esc(p.facility)})${open ? " – request already open" : ""}</option>`;
  }).join("");
  select.value = previous;
}

function renderRequestList() {
  const filter = $("#request-status-filter").value;
  const requests = state.requests
    .filter(r => filter === "all" || (filter === "open" ? isOpen(r) : r.status === filter))
    .sort((a, b) => new Date(b.reported_at) - new Date(a.reported_at));

  $("#request-list").innerHTML = requests.map(r => {
    const needsBottle = r.status === "needs_replacement" || r.status === "rejected";
    const action = needsBottle
      ? `<button class="btn btn-primary btn-sm" data-action="mark-replaced" data-id="${r.id}">Mark as replaced</button>` : "";
    return requestItemHtml(r, { showDetails: true, highlightUrgent: true, actionHtml: action });
  }).join("") || emptyHtml("No requests match this filter.");
}

function renderVerification() {
  const banner = $("#verification-role-banner");
  if (canVerify()) {
    banner.className = "role-banner is-allowed";
    banner.innerHTML = `${icon("shield")}<span>You are signed in as a verifier and can approve or reject replacements.</span>`;
  } else {
    banner.className = "role-banner is-blocked";
    banner.innerHTML = `${icon("info")}<span>Only verifiers can approve or reject. Use “Switch user” in the sidebar to try the verifier role.</span>`;
  }

  const waiting = state.requests
    .filter(r => r.status === "awaiting_verification")
    .sort((a, b) => new Date(a.replaced_at) - new Date(b.replaced_at));

  $("#verification-list").innerHTML = waiting.map(r => {
    const p = getPurifier(r.purifier_id);
    return `
      <div class="card verify-card">
        <div class="verify-head"><h2>${esc(r.id)}</h2>${badge(r.status)}</div>
        <dl class="verify-grid">
          <dt>Purifier</dt><dd>${esc(p.id)} · ${esc(p.name)}</dd>
          <dt>Location</dt><dd>${esc(p.facility)} – ${esc(p.location)}</dd>
          <dt>Replaced by</dt><dd>${esc(profileName(r.replaced_by))}</dd>
          <dt>Replaced at</dt><dd>${formatDateTime(r.replaced_at)}</dd>
          <dt>Notes</dt><dd>${esc(r.replacement_notes || "No notes")}</dd>
        </dl>
        <div class="verify-actions">
          <button class="btn btn-danger" data-action="reject" data-id="${r.id}">Reject</button>
          <button class="btn btn-success" data-action="approve" data-id="${r.id}">Approve</button>
        </div>
      </div>`;
  }).join("") || `<div class="card">${emptyHtml("No replacements are waiting for verification.")}</div>`;
}

// Requests shown in History: verified or rejected, after applying the filters
function getFilteredHistory() {
  const from = $("#history-from").value;
  const to = $("#history-to").value;
  const facility = $("#history-facility").value;
  const purifierId = $("#history-purifier").value;
  const status = $("#history-status").value;

  return state.requests.filter(r => {
    if (r.status !== "verified" && r.status !== "rejected") return false;
    const reportedAt = new Date(r.reported_at);
    if (from && reportedAt < new Date(from + "T00:00:00")) return false;
    if (to && reportedAt > new Date(to + "T23:59:59")) return false;
    if (facility !== "all" && getPurifier(r.purifier_id).facility !== facility) return false;
    if (purifierId !== "all" && r.purifier_id !== purifierId) return false;
    return status === "all" || r.status === status;
  }).sort((a, b) => new Date(b.verified_at) - new Date(a.verified_at));
}

function renderHistory() {
  fillSelect("#history-facility", facilityOptions(), "All facilities");
  fillSelect("#history-purifier", state.purifiers.map(p => ({ value: p.id, label: `${p.id} – ${p.name}` })), "All purifiers");

  const records = getFilteredHistory();

  // Statistics are calculated from the filtered records
  const verifiedCount = records.filter(r => r.status === "verified").length;
  const rate = records.length ? Math.round((verifiedCount / records.length) * 100) + "%" : "—";
  const totalMs = records.reduce((sum, r) => sum + (new Date(r.replaced_at) - new Date(r.reported_at)), 0);
  const average = records.length ? formatDuration(totalMs / records.length) : "—";

  $("#history-stats").innerHTML = [
    { label: "Total replacements",     value: records.length, iconName: "history",  tone: "blue" },
    { label: "Verification rate",      value: rate,           iconName: "shield",   tone: "green" },
    { label: "Average time to replace", value: average,       iconName: "activity", tone: "violet" }
  ].map(statCardHtml).join("");

  $("#history-table-body").innerHTML = records.map(r => {
    const p = getPurifier(r.purifier_id);
    return `
      <tr>
        <td class="id-cell">${esc(r.id)}</td>
        <td>${esc(p.name)}<span class="cell-sub">${esc(p.id)} · ${esc(p.facility)}, ${esc(p.location)}</span></td>
        <td>${esc(profileName(r.reported_by))}</td>
        <td>${esc(profileName(r.replaced_by))}</td>
        <td>${esc(profileName(r.verified_by))}</td>
        <td>${formatDateTime(r.reported_at)}</td>
        <td>${formatDateTime(r.replaced_at)}</td>
        <td>${formatDateTime(r.verified_at)}</td>
        <td>${badge(r.status)}</td>
      </tr>`;
  }).join("");
  $("#history-empty").hidden = records.length > 0;
}

/* ---------- 8. Request actions ---------- */
function openReportForm(purifierId) {
  showPage("requests");
  const select = $("#request-purifier");
  if (purifierId) select.value = purifierId;
  select.focus();
}

function handleRequestSubmit(event) {
  event.preventDefault();
  const select = $("#request-purifier");
  const purifier = getPurifier(select.value);
  setFieldError(select, "");

  if (!purifier) {
    setFieldError(select, "Choose the purifier that needs a new bottle.");
    return;
  }
  // Rule: one open request per purifier
  const existing = getOpenRequestForPurifier(purifier.id);
  if (existing) {
    setFieldError(select, `${purifier.id} already has an open request (${existing.id}).`);
    return;
  }

  const request = {
    id: makeNextId("REQ-", state.requests, 0, 1001),
    purifier_id: purifier.id,
    reported_by: currentUserId,
    reported_at: nowIso(),
    description: $("#request-description").value.trim(),
    status: "needs_replacement",
    replaced_by: null, replaced_at: null, replacement_notes: null,
    verified_by: null, verified_at: null, verification_notes: null
  };
  state.requests.push(request);
  purifier.status = "needs_replacement";   // keep the purifier in sync with its request
  addActivity("amber", `${currentUser().full_name} reported ${purifier.id} (${purifier.name}) as needing a new bottle`, request.id);

  commit();
  event.target.reset();
  showToast(`Request ${request.id} created for ${purifier.name}.`);
}

function openMarkReplaced(requestId) {
  if (!requireRole(canReplace(), "Only maintenance staff can record a replacement. Switch user to try this.")) return;
  const request = getRequest(requestId);
  const purifier = getPurifier(request.purifier_id);

  openDialog({
    title: "Mark bottle as replaced",
    body: `
      <p><strong>${esc(purifier.name)}</strong> · ${esc(purifier.facility)} – ${esc(purifier.location)}</p>
      <p class="list-item-meta">Recorded as replaced by ${esc(currentUser().full_name)} just now.</p>
      <div class="field" style="margin-top:14px">
        <label for="replace-notes">Notes <span class="optional">(optional)</span></label>
        <textarea id="replace-notes" rows="3" placeholder="For example: new 19 L bottle fitted, tap flushed."></textarea>
        <span class="field-error"></span>
      </div>`,
    confirmText: "Mark as replaced",
    onConfirm() {
      request.status = "awaiting_verification";
      request.replaced_by = currentUserId;
      request.replaced_at = nowIso();
      request.replacement_notes = $("#replace-notes").value.trim();
      // Clear any earlier rejection so the verifier sees a fresh submission
      request.verified_by = null; request.verified_at = null; request.verification_notes = null;
      purifier.status = "awaiting_verification";
      addActivity("blue", `${currentUser().full_name} replaced the bottle on ${purifier.id} (${purifier.name})`, request.id);
      commit();
      showToast(`${purifier.name} is now awaiting verification.`);
    }
  });
}

/* ---------- 9. Verification actions ---------- */
function openApprove(requestId) {
  if (!requireRole(canVerify(), "Only verifiers can approve replacements. Switch user to try this.")) return;
  const request = getRequest(requestId);
  const purifier = getPurifier(request.purifier_id);

  openDialog({
    title: "Approve replacement",
    body: `<p>Confirm that the new bottle on <strong>${esc(purifier.name)}</strong> (${esc(purifier.location)}) was fitted correctly.</p>
           <p class="list-item-meta">The purifier will return to Ready to use.</p>`,
    confirmText: "Approve",
    confirmClass: "btn-success",
    onConfirm() {
      request.status = "verified";
      request.verified_by = currentUserId;
      request.verified_at = nowIso();
      request.verification_notes = "Approved";
      purifier.status = "ready";
      purifier.last_replacement_at = request.replaced_at;
      addActivity("green", `${currentUser().full_name} approved the replacement on ${purifier.id} (${purifier.name})`, request.id);
      commit();
      showToast(`${purifier.name} is ready to use.`);
    }
  });
}

function openReject(requestId) {
  if (!requireRole(canVerify(), "Only verifiers can reject replacements. Switch user to try this.")) return;
  const request = getRequest(requestId);
  const purifier = getPurifier(request.purifier_id);

  openDialog({
    title: "Reject replacement",
    body: `
      <p>Explain what is wrong with the replacement on <strong>${esc(purifier.name)}</strong>. Staff will see this reason.</p>
      <div class="field" style="margin-top:14px">
        <label for="reject-reason">Reason</label>
        <textarea id="reject-reason" rows="3"></textarea>
        <span class="field-error"></span>
      </div>`,
    confirmText: "Reject",
    confirmClass: "btn-danger",
    onConfirm() {
      const reasonInput = $("#reject-reason");
      const reason = reasonInput.value.trim();
      if (!reason) {
        setFieldError(reasonInput, "Enter a reason so staff know what to fix.");
        return false;                       // keep the dialog open
      }
      request.status = "rejected";
      request.verified_by = currentUserId;
      request.verified_at = nowIso();
      request.verification_notes = reason;
      purifier.status = "needs_replacement"; // back to needing attention
      addActivity("red", `${currentUser().full_name} rejected the replacement on ${purifier.id} (${purifier.name})`, request.id);
      commit();
      showToast(`Replacement rejected. ${purifier.name} needs attention.`, "error");
    }
  });
}

/* ---------- 10. Purifier actions ---------- */
function openAddPurifier() {
  const facilityList = [...new Set(state.purifiers.map(p => p.facility))]
    .map(f => `<option value="${esc(f)}"></option>`).join("");

  openDialog({
    title: "Add purifier",
    body: `
      <div class="field"><label for="new-name">Name</label>
        <input type="text" id="new-name" placeholder="e.g. Science Lab Purifier"><span class="field-error"></span></div>
      <div class="field"><label for="new-facility">Facility</label>
        <input type="text" id="new-facility" list="facility-list" placeholder="Choose or type a facility">
        <datalist id="facility-list">${facilityList}</datalist><span class="field-error"></span></div>
      <div class="field"><label for="new-location">Specific location</label>
        <input type="text" id="new-location" placeholder="e.g. Room 204, near the door"><span class="field-error"></span></div>`,
    confirmText: "Add purifier",
    onConfirm() {
      const nameInput = $("#new-name");
      const facilityInput = $("#new-facility");
      const locationInput = $("#new-location");
      let valid = true;

      [[nameInput, "Enter a name for the purifier."],
       [facilityInput, "Enter the facility name."],
       [locationInput, "Enter where the purifier is located."]].forEach(([input, message]) => {
        const missing = input.value.trim() === "";
        setFieldError(input, missing ? message : "");
        if (missing) valid = false;
      });
      if (!valid) { showToast("Fill in the highlighted fields.", "error"); return false; }

      const duplicate = state.purifiers.some(p =>
        p.facility.toLowerCase() === facilityInput.value.trim().toLowerCase() &&
        p.location.toLowerCase() === locationInput.value.trim().toLowerCase());
      if (duplicate) {
        setFieldError(locationInput, "A purifier is already registered at this location.");
        showToast("That location already has a purifier.", "error");
        return false;
      }

      const purifier = {
        id: makeNextId("PUR-", state.purifiers, 3, 1),
        name: nameInput.value.trim(),
        facility: facilityInput.value.trim(),
        location: locationInput.value.trim(),
        status: "ready",
        last_replacement_at: null
      };
      state.purifiers.push(purifier);
      commit();
      showToast(`${purifier.id} added: ${purifier.name}.`);
    }
  });
}

function openPurifierDetails(purifierId) {
  const p = getPurifier(purifierId);
  const requests = state.requests.filter(r => r.purifier_id === p.id)
    .sort((a, b) => new Date(b.reported_at) - new Date(a.reported_at));
  const row = (label, value) => `<div class="detail-row"><span>${label}</span><span>${value}</span></div>`;

  openDialog({
    title: p.name,
    body: row("ID", esc(p.id)) + row("Facility", esc(p.facility)) + row("Location", esc(p.location)) +
          row("Status", badge(p.status)) + row("Last replacement", formatDate(p.last_replacement_at)) +
          `<h3 class="detail-title">Maintenance requests</h3>` +
          (requests.map(r => row(`${esc(r.id)} · ${formatDateTime(r.reported_at)}`, badge(r.status))).join("")
            || `<p class="list-item-meta">No requests for this purifier yet.</p>`)
  });
}

function openNotifications() {
  const needsAttention = state.requests.filter(r => r.status === "needs_replacement" || r.status === "rejected").length;
  const awaiting = state.requests.filter(r => r.status === "awaiting_verification").length;
  const body = needsAttention + awaiting === 0
    ? "<p>You’re all caught up. No outstanding requests.</p>"
    : `<p><strong>${needsAttention}</strong> purifier(s) need a new bottle.</p>
       <p><strong>${awaiting}</strong> replacement(s) are waiting for verification.</p>`;
  openDialog({ title: "Notifications", body });
}

function openResetConfirm() {
  openDialog({
    title: "Reset sample data",
    body: "<p>This removes every change you made and restores the original sample data. This cannot be undone.</p>",
    confirmText: "Reset data",
    confirmClass: "btn-danger",
    onConfirm() {
      resetData();
      showToast("Sample data restored.");
    }
  });
}

/* ---------- 11. Navigation ---------- */
function showPage(pageName) {
  document.querySelectorAll(".page").forEach(page => page.classList.toggle("active", page.id === `page-${pageName}`));
  document.querySelectorAll(".nav-link").forEach(link => link.classList.toggle("active", link.dataset.page === pageName));
  $("#page-title").textContent = PAGES[pageName].title;
  $("#page-description").textContent = PAGES[pageName].description;
  setSidebarOpen(false);
  window.scrollTo(0, 0);
}

function setSidebarOpen(isOpen) {
  $("#sidebar").classList.toggle("open", isOpen);
  $("#sidebar-backdrop").classList.toggle("open", isOpen);
}

/* ---------- 12. Events & start-up ---------- */
function handleActionClick(event) {
  const element = event.target.closest("[data-action], [data-go]");
  if (!element) return;
  if (element.dataset.go) { showPage(element.dataset.go); return; }

  const id = element.dataset.id;
  const actions = {
    "report-problem": () => openReportForm(""),
    "report-for":     () => openReportForm(id),
    "view-purifier":  () => openPurifierDetails(id),
    "mark-replaced":  () => openMarkReplaced(id),
    "approve":        () => openApprove(id),
    "reject":         () => openReject(id)
  };
  if (actions[element.dataset.action]) actions[element.dataset.action]();
}

function handleDialogClick(event) {
  if (event.target.closest("[data-dialog-close]") || event.target === $("#app-dialog")) {
    closeDialog();
  } else if (event.target.closest("#dialog-confirm") && dialogConfirmHandler) {
    if (dialogConfirmHandler() !== false) closeDialog();
  }
}

function clearHistoryFilters() {
  ["#history-from", "#history-to"].forEach(sel => { $(sel).value = ""; });
  ["#history-facility", "#history-purifier", "#history-status"].forEach(sel => { $(sel).value = "all"; });
  renderHistory();
}

function bindEvents() {
  document.querySelectorAll(".nav-link").forEach(link =>
    link.addEventListener("click", () => showPage(link.dataset.page)));
  document.addEventListener("click", handleActionClick);
  $("#app-dialog").addEventListener("click", handleDialogClick);

  $("#menu-toggle").addEventListener("click", () => setSidebarOpen(true));
  $("#sidebar-backdrop").addEventListener("click", () => setSidebarOpen(false));
  $("#notification-btn").addEventListener("click", openNotifications);
  $("#reset-data-btn").addEventListener("click", openResetConfirm);
  $("#add-purifier-btn").addEventListener("click", openAddPurifier);

  $("#user-switcher").addEventListener("change", event => {
    currentUserId = event.target.value;
    commit();
    showToast(`Now using AquaTrack as ${currentUser().full_name}.`);
  });

  // Live search and filters
  $("#purifier-search").addEventListener("input", renderPurifiers);
  $("#purifier-status-filter").addEventListener("change", renderPurifiers);
  $("#purifier-facility-filter").addEventListener("change", renderPurifiers);
  $("#request-status-filter").addEventListener("change", renderRequestList);
  ["#history-from", "#history-to", "#history-facility", "#history-purifier", "#history-status"]
    .forEach(sel => $(sel).addEventListener("change", renderHistory));
  $("#history-clear").addEventListener("click", clearHistoryFilters);

  // Request form
  $("#request-form").addEventListener("submit", handleRequestSubmit);
  $("#request-purifier").addEventListener("change", event => setFieldError(event.target, ""));
}

function init() {
  state = loadData() || createSeedData();
  let savedUser = null;
  try { savedUser = localStorage.getItem(USER_KEY); } catch (error) { /* storage unavailable */ }
  currentUserId = getProfile(savedUser) ? savedUser : DEFAULT_USER_ID;

  bindEvents();
  showPage("dashboard");
  commit();
}

init();
