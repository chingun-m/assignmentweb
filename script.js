"use strict";

/* =========================================================
   AquaTrack – script.js (Supabase version)
   Sections:
   1 Constants           5 Dialog & toast        9 Verification actions
   2 Authentication      6 Rendering helpers     10 Purifier actions
   3 Data access layer   7 Page renderers        11 Navigation
   4 Small helpers       8 Request actions       12 Events & start-up

   Needs: supabase-config.js (loaded first) which provides `db`
   and `supabaseConfigured`. The database rules live in schema.sql.

   How data flows now:
   - loadData() reads all tables from Supabase into `state`.
   - Actions send ONE change to Supabase, then call refreshData().
   - The database triggers update the purifier status and activity
     feed, so refreshData() brings back the correct, final result.
   ========================================================= */

/* ---------- 1. Constants ---------- */
const URGENT_AFTER_HOURS = 24;       // open requests older than this are highlighted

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

const ROLE_LABELS = { user: "Facility user", staff: "Maintenance staff", verifier: "Verifier", admin: "Administrator" };

const PAGES = {
  dashboard:    { title: "Dashboard", description: "Overview of purifier maintenance across all facilities." },
  purifiers:    { title: "Purifiers", description: "Every registered purifier and its current status." },
  requests:     { title: "Replacement Requests", description: "Report an empty bottle and record replacements." },
  verification: { title: "Verification", description: "Check completed replacements and approve or reject them." },
  history:      { title: "History & Reports", description: "Completed and rejected requests with maintenance statistics." },
  users:        { title: "Users", description: "See everyone with an account and change their role." }
};

// Everything shown on screen comes from this one object (loaded from Supabase)
let state = { profiles: [], purifiers: [], requests: [], activity: [] };
let currentUserId = null;      // id of the signed-in user (matches profiles.id)
let activeUserId = null;       // the user whose app session is running (prevents double start-up)
let authMode = "signin";       // login screen mode: "signin" or "signup"
let dialogConfirmHandler = null;

/* ---------- 2. Authentication ---------- */

// Shows exactly one of the three top-level screens
function showScreen(name) {            // "loading" | "auth" | "app"
  $("#loading-screen").hidden = name !== "loading";
  $("#auth-screen").hidden = name !== "auth";
  $("#app").hidden = name !== "app";
}

function setAuthMessage(text, type = "error") {
  const message = $("#auth-message");
  message.textContent = text;
  message.classList.toggle("info", type === "info");
}

// Switches the login card between "Sign in" and "Create account"
function setAuthMode(mode) {
  authMode = mode;
  const signingUp = mode === "signup";
  $("#auth-title").textContent = signingUp ? "Create account" : "Sign in";
  $("#auth-subtitle").textContent = signingUp
    ? "Create an account to report and track purifier problems."
    : "Sign in to manage water purifier maintenance.";
  $("#auth-submit").textContent = signingUp ? "Create account" : "Sign in";
  $("#auth-switch-text").textContent = signingUp ? "Already have an account?" : "New to AquaTrack?";
  $("#auth-switch-btn").textContent = signingUp ? "Sign in" : "Create an account";
  $("#auth-name-field").hidden = !signingUp;
  $("#auth-password").autocomplete = signingUp ? "new-password" : "current-password";
  setAuthMessage("");
}

// Turns Supabase's technical messages into plain English
function friendlyAuthError(error) {
  const text = (error.message || "").toLowerCase();
  if (text.includes("invalid login")) return "Email or password is incorrect.";
  if (text.includes("already registered")) return "An account with this email already exists. Try signing in.";
  if (text.includes("not confirmed")) return "Please confirm your email first. Check your inbox for the link.";
  if (text.includes("rate limit")) return "Too many attempts. Please wait a minute and try again.";
  if (text.includes("at least")) return "Password must be at least 6 characters.";
  return error.message || "Something went wrong. Please try again.";
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const name = $("#auth-name").value.trim();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const signingUp = authMode === "signup";

  // Basic checks before we contact the server
  if (signingUp && !name) return setAuthMessage("Enter your full name.");
  if (!email.includes("@")) return setAuthMessage("Enter a valid email address.");
  if (password.length < 6) return setAuthMessage("Password must be at least 6 characters.");

  setAuthMessage("");
  const button = $("#auth-submit");
  button.disabled = true;
  button.textContent = "Please wait…";

  try {
    if (signingUp) {
      // full_name is picked up by the database trigger that creates the profile
      const { data, error } = await db.auth.signUp({ email, password, options: { data: { full_name: name } } });
      if (error) throw error;
      if (!data.session) {
        // Email confirmation is switched on in Supabase, so they must confirm first
        setAuthMode("signin");
        setAuthMessage("Account created. Check your email to confirm it, then sign in.", "info");
      }
      // If a session came back, onAuthStateChange (section 12) signs them in automatically
    } else {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    setAuthMessage(friendlyAuthError(error));
  } finally {
    button.disabled = false;
    button.textContent = authMode === "signup" ? "Create account" : "Sign in";
  }
}

async function signOut() {
  await db.auth.signOut();
  showSignedOut();
}

// Called when a user is signed in (page load with saved session, or fresh login)
async function startApp(user) {
  if (activeUserId === user.id) return;     // already running for this user
  activeUserId = user.id;
  currentUserId = user.id;
  showScreen("loading");

  try {
    await loadData();
  } catch (error) {
    activeUserId = null;
    await db.auth.signOut();
    showScreen("auth");
    setAuthMessage(`Could not load data: ${friendlyDbError(error)} Did you run schema.sql?`);
    return;
  }

  if (!currentUser()) {
    // Signed in, but no profile row exists (the sign-up trigger from schema.sql is missing)
    activeUserId = null;
    await db.auth.signOut();
    showScreen("auth");
    setAuthMessage("Your profile was not found. Check that schema.sql ran completely.");
    return;
  }

  showScreen("app");
  showPage("dashboard");
  renderAll();
}

function showSignedOut() {
  activeUserId = null;
  currentUserId = null;
  state = { profiles: [], purifiers: [], requests: [], activity: [] };
  $("#auth-password").value = "";
  showScreen("auth");
}

/* ---------- 3. Data access layer (all Supabase queries live here) ---------- */

// Supabase returns { data, error }. This throws the error so callers can use try/catch.
function check(result) {
  if (result.error) throw result.error;
  return result.data;
}

function friendlyDbError(error) {
  if (error.code === "23505") return "That purifier already has an open request.";
  if (error.code === "42501" || error.code === "PGRST116") {
    return "That change was not allowed. Your role may not permit it, or someone else already updated it.";
  }
  return error.message || "Something went wrong. Please try again.";
}

// Reads every table into `state`
async function loadData() {
  const [profiles, purifiers, requests, activity] = await Promise.all([
    db.from("profiles").select("*"),
    db.from("purifiers").select("*").order("id"),
    db.from("replacement_requests").select("*").order("reported_at", { ascending: false }),
    db.from("activity").select("*").order("at", { ascending: false }).limit(30)
  ]);
  state = {
    profiles: check(profiles),
    purifiers: check(purifiers),
    requests: check(requests),
    activity: check(activity)
  };
}

// Reload from the database and redraw. Used after every change, and on a timer.
async function refreshData() {
  try {
    await loadData();
    renderAll();
  } catch (error) {
    console.warn("Could not refresh data.", error);
  }
}

// One function per kind of change. The database sets ids and statuses.
async function insertRequest(purifierId, description) {
  return check(await db.from("replacement_requests")
    .insert({ purifier_id: purifierId, reported_by: currentUserId, description: description || null })
    .select().single());
}

async function updateRequest(requestId, changes) {
  return check(await db.from("replacement_requests")
    .update(changes).eq("id", requestId).select().single());
}

async function insertPurifier(fields) {
  return check(await db.from("purifiers").insert(fields).select().single());
}

async function updateProfileRole(profileId, role) {
  return check(await db.from("profiles").update({ role }).eq("id", profileId).select().single());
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
const hasRole = (...roles) => Boolean(currentUser()) && roles.includes(currentUser().role);
const canReplace = () => hasRole("staff", "admin");
const canVerify = () => hasRole("verifier", "admin");

function requireRole(isAllowed, message) {
  if (!isAllowed) showToast(message, "error");
  return isAllowed;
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
  renderUsers();
}

function renderCurrentUser() {
  const user = currentUser();
  $("#profile-avatar").textContent = initials(user.full_name);
  $("#profile-name").textContent = user.full_name;
  $("#profile-role").textContent = ROLE_LABELS[user.role];
  $("#header-user-name").textContent = user.full_name;
  $("#header-user-role").textContent = ROLE_LABELS[user.role];
  $("#request-reporter-name").textContent = user.full_name;

  // The Users page is for admins only
  const isAdmin = user.role === "admin";
  $("#nav-users").hidden = !isAdmin;
  if (!isAdmin && $("#page-users").classList.contains("active")) showPage("dashboard");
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
      <td class="id-cell" data-label="ID">${esc(p.id)}</td>
      <td data-label="Name">${esc(p.name)}</td>
      <td data-label="Facility">${esc(p.facility)}</td>
      <td data-label="Location">${esc(p.location)}</td>
      <td data-label="Status">${badge(p.status)}</td>
      <td data-label="Last replacement">${formatDate(p.last_replacement_at)}</td>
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
    banner.innerHTML = `${icon("shield")}<span>You can approve or reject replacements, except ones you performed yourself.</span>`;
  } else {
    banner.className = "role-banner is-blocked";
    banner.innerHTML = `${icon("info")}<span>Only verifiers and administrators can approve or reject. You are signed in as ${esc(ROLE_LABELS[currentUser().role])}.</span>`;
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
        <td class="id-cell" data-label="Request">${esc(r.id)}</td>
        <td data-label="Purifier"><div>${esc(p.name)}<span class="cell-sub">${esc(p.id)} · ${esc(p.facility)}, ${esc(p.location)}</span></div></td>
        <td data-label="Reporter">${esc(profileName(r.reported_by))}</td>
        <td data-label="Replaced by">${esc(profileName(r.replaced_by))}</td>
        <td data-label="Verifier">${esc(profileName(r.verified_by))}</td>
        <td data-label="Reported">${formatDateTime(r.reported_at)}</td>
        <td data-label="Replaced">${formatDateTime(r.replaced_at)}</td>
        <td data-label="Verified">${formatDateTime(r.verified_at)}</td>
        <td data-label="Status">${badge(r.status)}</td>
      </tr>`;
  }).join("");
  $("#history-empty").hidden = records.length > 0;
}

// Users page (admins only): everyone with an account and a dropdown to change their role
function renderUsers() {
  const body = $("#users-table-body");
  if (!hasRole("admin")) { body.innerHTML = ""; return; }

  body.innerHTML = [...state.profiles]
    .sort((a, b) => a.full_name.localeCompare(b.full_name))
    .map(profile => {
      const isSelf = profile.id === currentUserId;
      const options = Object.entries(ROLE_LABELS)
        .map(([value, label]) => `<option value="${value}" ${profile.role === value ? "selected" : ""}>${label}</option>`)
        .join("");
      return `
        <tr>
          <td data-label="Name"><div>${esc(profile.full_name)}${isSelf ? '<span class="cell-sub">This is you</span>' : ""}</div></td>
          <td data-label="Email">${esc(profile.email || "—")}</td>
          <td data-label="Role">
            <select class="role-select" data-user-id="${profile.id}" aria-label="Role for ${esc(profile.full_name)}"
              ${isSelf ? 'disabled title="You can’t change your own role"' : ""}>${options}</select>
          </td>
          <td data-label="Joined">${formatDate(profile.created_at)}</td>
        </tr>`;
    }).join("");
}

// Asks for confirmation, then saves the new role
function handleRoleChange(event) {
  const select = event.target.closest(".role-select");
  if (!select) return;
  const profile = state.profiles.find(p => p.id === select.dataset.userId);
  const newRole = select.value;

  openDialog({
    title: "Change role",
    body: `<p>Change <strong>${esc(profile.full_name)}</strong> from ${ROLE_LABELS[profile.role]} to <strong>${ROLE_LABELS[newRole]}</strong>?</p>
           <p class="list-item-meta">The change applies the next time their screen refreshes.</p>`,
    confirmText: "Change role",
    async onConfirm() {
      await updateProfileRole(profile.id, newRole);
      await refreshData();
      showToast(`${profile.full_name} is now ${ROLE_LABELS[newRole]}.`);
    }
  });
}

/* ---------- 8. Request actions ---------- */

// Who may do what (the database enforces this too; these checks give friendly messages)
const canAddPurifier = () => hasRole("staff", "verifier", "admin");

function roleMessage(action) {
  return `Only ${action} can do this. You are signed in as ${ROLE_LABELS[currentUser().role]}.`;
}

// A person may not verify a replacement they performed themselves
function isOwnReplacement(request) {
  const isOwn = request.replaced_by === currentUserId;
  if (isOwn) showToast("You can’t verify a replacement you performed. Ask another verifier.", "error");
  return isOwn;
}

function openReportForm(purifierId) {
  showPage("requests");
  const select = $("#request-purifier");
  if (purifierId) select.value = purifierId;
  select.focus();
}

async function handleRequestSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const select = $("#request-purifier");
  const purifier = getPurifier(select.value);
  setFieldError(select, "");

  if (!purifier) {
    setFieldError(select, "Choose the purifier that needs a new bottle.");
    return;
  }
  // Friendly early check (the database also blocks duplicates)
  const existing = getOpenRequestForPurifier(purifier.id);
  if (existing) {
    setFieldError(select, `${purifier.id} already has an open request (${existing.id}).`);
    return;
  }

  const button = $("button[type='submit']", form);
  button.disabled = true;
  try {
    const request = await insertRequest(purifier.id, $("#request-description").value.trim());
    await refreshData();
    form.reset();
    showToast(`Request ${request.id} created for ${purifier.name}.`);
  } catch (error) {
    showToast(friendlyDbError(error), "error");
    await refreshData();
  } finally {
    button.disabled = false;
  }
}

function openMarkReplaced(requestId) {
  if (!requireRole(canReplace(), roleMessage("maintenance staff and administrators"))) return;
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
    async onConfirm() {
      const notes = $("#replace-notes").value.trim();
      await updateRequest(requestId, {
        status: "awaiting_verification",
        replaced_by: currentUserId,
        replaced_at: nowIso(),
        replacement_notes: notes || null,
        // Clear any earlier rejection so the verifier sees a fresh submission
        verified_by: null, verified_at: null, verification_notes: null
      });
      await refreshData();
      showToast(`${purifier.name} is now awaiting verification.`);
    }
  });
}

/* ---------- 9. Verification actions ---------- */
function openApprove(requestId) {
  if (!requireRole(canVerify(), roleMessage("verifiers and administrators"))) return;
  const request = getRequest(requestId);
  const purifier = getPurifier(request.purifier_id);
  if (isOwnReplacement(request)) return;

  openDialog({
    title: "Approve replacement",
    body: `<p>Confirm that the new bottle on <strong>${esc(purifier.name)}</strong> (${esc(purifier.location)}) was fitted correctly.</p>
           <p class="list-item-meta">The purifier will return to Ready to use.</p>`,
    confirmText: "Approve",
    confirmClass: "btn-success",
    async onConfirm() {
      await updateRequest(requestId, {
        status: "verified",
        verified_by: currentUserId,
        verified_at: nowIso(),
        verification_notes: "Approved"
      });
      await refreshData();
      showToast(`${purifier.name} is ready to use.`);
    }
  });
}

function openReject(requestId) {
  if (!requireRole(canVerify(), roleMessage("verifiers and administrators"))) return;
  const request = getRequest(requestId);
  const purifier = getPurifier(request.purifier_id);
  if (isOwnReplacement(request)) return;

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
    async onConfirm() {
      const reasonInput = $("#reject-reason");
      const reason = reasonInput.value.trim();
      if (!reason) {
        setFieldError(reasonInput, "Enter a reason so staff know what to fix.");
        return false;                       // keep the dialog open
      }
      await updateRequest(requestId, {
        status: "rejected",
        verified_by: currentUserId,
        verified_at: nowIso(),
        verification_notes: reason
      });
      await refreshData();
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
    async onConfirm() {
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

      const purifier = await insertPurifier({
        name: nameInput.value.trim(),
        facility: facilityInput.value.trim(),
        location: locationInput.value.trim()
      });
      await refreshData();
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

/* ---------- 11. Navigation ---------- */
function showPage(pageName) {
  if (pageName === "users" && !hasRole("admin")) pageName = "dashboard";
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

// Handles Cancel / Close and the confirm button. Confirm handlers may be async:
// we disable the button while waiting, and keep the dialog open if the handler
// returns false (validation failed) or throws (the database refused the change).
async function handleDialogClick(event) {
  if (event.target.closest("[data-dialog-close]") || event.target === $("#app-dialog")) {
    closeDialog();
    return;
  }
  const confirmButton = event.target.closest("#dialog-confirm");
  if (!confirmButton || !dialogConfirmHandler) return;

  confirmButton.disabled = true;
  try {
    const result = await dialogConfirmHandler();
    if (result === false) confirmButton.disabled = false;
    else closeDialog();
  } catch (error) {
    showToast(friendlyDbError(error), "error");
    confirmButton.disabled = false;
  }
}

function clearHistoryFilters() {
  ["#history-from", "#history-to"].forEach(sel => { $(sel).value = ""; });
  ["#history-facility", "#history-purifier", "#history-status"].forEach(sel => { $(sel).value = "all"; });
  renderHistory();
}

function bindEvents() {
  // Login screen
  $("#auth-form").addEventListener("submit", handleAuthSubmit);
  $("#auth-switch-btn").addEventListener("click", () => setAuthMode(authMode === "signin" ? "signup" : "signin"));

  // Main app
  document.querySelectorAll(".nav-link").forEach(link =>
    link.addEventListener("click", () => showPage(link.dataset.page)));
  document.addEventListener("click", handleActionClick);
  $("#app-dialog").addEventListener("click", handleDialogClick);

  $("#menu-toggle").addEventListener("click", () => setSidebarOpen(true));
  $("#sidebar-backdrop").addEventListener("click", () => setSidebarOpen(false));
  $("#notification-btn").addEventListener("click", openNotifications);
  $("#sign-out-btn").addEventListener("click", signOut);
  $("#add-purifier-btn").addEventListener("click", () => {
    if (requireRole(canAddPurifier(), roleMessage("maintenance staff, verifiers and administrators"))) openAddPurifier();
  });

  // Live search and filters
  $("#purifier-search").addEventListener("input", renderPurifiers);
  $("#purifier-status-filter").addEventListener("change", renderPurifiers);
  $("#purifier-facility-filter").addEventListener("change", renderPurifiers);
  $("#request-status-filter").addEventListener("change", renderRequestList);
  ["#history-from", "#history-to", "#history-facility", "#history-purifier", "#history-status"]
    .forEach(sel => $(sel).addEventListener("change", renderHistory));
  $("#history-clear").addEventListener("click", clearHistoryFilters);

  // Users page: role dropdowns. Closing the dialog redraws the table, which resets
  // a dropdown whose change was cancelled.
  $("#users-table-body").addEventListener("change", handleRoleChange);
  $("#app-dialog").addEventListener("close", renderUsers);

  // Request form
  $("#request-form").addEventListener("submit", handleRequestSubmit);
  $("#request-purifier").addEventListener("change", event => setFieldError(event.target, ""));
}

async function init() {
  bindEvents();
  setAuthMode("signin");

  // Stop early with a clear message if the keys have not been pasted in yet
  if (!supabaseConfigured) {
    $("#auth-setup-notice").hidden = false;
    $("#auth-submit").disabled = true;
    showScreen("auth");
    return;
  }

  // Runs on page load (saved session), sign in and sign out.
  // setTimeout avoids a known Supabase deadlock when calling the database inside this callback.
  db.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if (session) startApp(session.user);
      else showSignedOut();
    }, 0);
  });

  // Backup check in case the listener above has not fired yet
  const { data } = await db.auth.getSession();
  if (data.session) startApp(data.session.user);
  else showSignedOut();

  // Keep the screen fresh when other people make changes
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && activeUserId) refreshData();
  });
  setInterval(() => {
    if (activeUserId && !document.hidden && !$("#app-dialog").open) refreshData();
  }, 30000);
}

init();
