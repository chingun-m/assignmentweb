"use strict";

/* =========================================================
   1 Constants & text      5 Dialog & toast        9 Verification actions
   2 Page shell (menu)     6 Rendering helpers     10 Purifier & user actions
   3 Authentication        7 Page renderers        11 Events & start-up
   4 Data access layer     8 Request actions
   ========================================================= */

/* ---------- 1. Constants & text ---------- */
const PAGE = document.body.dataset.page;
const URGENT_AFTER_HOURS = 24;

const STATUS_LABELS = {
  ready: "Ашиглахад бэлэн",
  needs_replacement: "Солих шаардлагатай",
  awaiting_verification: "Баталгаажуулалт хүлээж буй",
  verified: "Баталгаажсан",
  rejected: "Татгалзсан"
};
const BADGE_CLASS = {
  ready: "badge-ready",
  needs_replacement: "badge-needs",
  awaiting_verification: "badge-awaiting",
  verified: "badge-verified",
  rejected: "badge-rejected"
};
const OPEN_STATUSES = ["needs_replacement", "awaiting_verification", "rejected"];

const ROLE_LABELS = {
  user: "Хэрэглэгч",
  staff: "Засвар үйлчилгээний ажилтан",
  admin: "Админ"
};

const PAGES = {
  dashboard:    { file: "index.html",        icon: "dashboard", title: "Хяналтын самбар",   description: "Бүх байгууллагын цэвэршүүлэгчийн засвар үйлчилгээний тойм." },
  purifiers:    { file: "purifiers.html",    icon: "purifier",  title: "Цэвэршүүлэгчид",    description: "Хариуцсан цэвэршүүлэгч болон тэдгээрийн одоогийн төлөв.", staffOrAdminOnly: true },
  requests:     { file: "requests.html",     icon: "clipboard", title: "Солих хүсэлт",      description: "Сав дууссан тухай мэдээлж, солилтыг бүртгэнэ." },
  verification: { file: "verification.html", icon: "shield",    title: "Баталгаажуулалт",   description: "Хийгдсэн солилтыг шалгаж, зөвшөөрөх эсвэл татгалзана.", adminOnly: true },
  history:      { file: "history.html",      icon: "history",   title: "Түүх ба тайлан",    description: "Дууссан болон татгалзсан хүсэлтүүд, статистик." },
  users:        { file: "users.html",        icon: "users",     title: "Хэрэглэгчид",       description: "Бүртгэлтэй хэрэглэгчдийг харж, эрхийг нь өөрчилнө.", adminOnly: true },
  locations:    { file: "locations.html",    icon: "pin",       title: "Байршлын хүсэлт",    description: "Байршлаа газрын зураг дээр тэмдэглэж, админаар батлуулна.", userOrAdminOnly: true }
};

let state = { profiles: [], purifiers: [], requests: [], activity: [], locations: [] };
let selectedLocation = null;
let locationMap = null;
let locationMarker = null;
let currentUserId = null;      // id of the signed-in user (matches profiles.id)
let activeUserId = null;       // prevents starting the app twice for the same user
let authMode = "signin";       // login page mode: "signin" or "signup"
let loginAttempted = false;    // true once the login form was submitted on this page load
let redirecting = false;       // set once we have started moving to another page
let recoveryMode = false;      // true while the person is choosing a new password (reset link)
let passwordResetComplete = false; // keeps auth events from redirecting after a successful reset
let dialogConfirmHandler = null;

const ICON_PATHS = {
  droplet: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
  dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  purifier: '<path d="M8 3h8l1 4v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V7z"/><path d="M7 11h10"/><path d="M12 14v3"/>',
  clipboard: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  activity: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.48 12H2"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>'
};
const SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">${
  Object.entries(ICON_PATHS).map(([name, body]) => `<symbol id="i-${name}" viewBox="0 0 24 24">${body}</symbol>`).join("")
}</svg>`;

/* ---------- 2. Page shell (sidebar and top bar) ---------- */
function renderShell() {
  const user = currentUser();
  const links = Object.entries(PAGES)
    .filter(([, page]) => (!page.adminOnly || user.role === "admin") && (!page.staffOrAdminOnly || ["staff", "admin"].includes(user.role)) && (!page.userOrAdminOnly || ["user", "admin"].includes(user.role)))
    .map(([name, page]) => `
      <a class="nav-link ${name === PAGE ? "active" : ""}" href="${page.file}">
        ${icon(page.icon)}<span>${page.title}</span>
        ${name === "requests" || name === "verification" ? `<span class="nav-badge" id="nav-badge-${name}" hidden>0</span>` : ""}
      </a>`).join("");

  $("#sidebar").innerHTML = `
    <div class="brand"><span class="brand-mark">${icon("droplet")}</span><span class="brand-name">AquaTrack</span></div>
    <nav class="nav" aria-label="Үндсэн цэс">${links}</nav>
    <div class="sidebar-footer">
      <div class="profile">
        <span class="avatar">${esc(initials(user.full_name))}</span>
        <div class="profile-text">
          <span class="profile-name">${esc(user.full_name)}</span>
          <span class="profile-role">${ROLE_LABELS[user.role]}</span>
        </div>
      </div>
      <button class="reset-btn" type="button" data-action="sign-out">${icon("logout")}<span>Гарах</span></button>
    </div>`;

  $("#topbar").innerHTML = `
    <button class="icon-btn menu-toggle" type="button" data-action="open-menu" aria-label="Цэс нээх">${icon("menu")}</button>
    <div class="topbar-title"><h1>${PAGES[PAGE].title}</h1><p>${PAGES[PAGE].description}</p></div>
    <div class="topbar-actions">
      <button class="icon-btn notif-btn" type="button" data-action="notifications" aria-label="Мэдэгдэл">
        ${icon("bell")}<span class="notif-count" id="notification-count" hidden>0</span>
      </button>
      <div class="topbar-user">
        <span class="topbar-user-name">${esc(user.full_name)}</span>
        <span class="topbar-user-role">${ROLE_LABELS[user.role]}</span>
      </div>
    </div>`;
}

function setSidebarOpen(isOpen) {
  $("#sidebar").classList.toggle("open", isOpen);
  $("#sidebar-backdrop").classList.toggle("open", isOpen);
}

/* ---------- 3. Authentication ---------- */
function setAuthMessage(text, type = "error") {
  const message = $("#auth-message");
  message.textContent = text;
  message.classList.toggle("info", type === "info");
}

const AUTH_TEXT = {
  signin: {
    title: "Нэвтрэх", submit: "Нэвтрэх",
    subtitle: "Цэвэршүүлэгчийн засвар үйлчилгээг удирдахын тулд нэвтэрнэ үү.",
    switchText: "AquaTrack-д шинэ юу?", switchBtn: "Бүртгүүлэх"
  },
  signup: {
    title: "Бүртгүүлэх", submit: "Бүртгэл үүсгэх",
    subtitle: "Цэвэршүүлэгчийн асуудлыг мэдээлэх, хянахын тулд бүртгүүлнэ үү.",
    switchText: "Бүртгэлтэй юу?", switchBtn: "Нэвтрэх"
  },
  forgot: {
    title: "Нууц үг сэргээх", submit: "Холбоос илгээх",
    subtitle: "Бүртгэлтэй имэйл хаягаа оруулна уу. Нууц үг шинэчлэх холбоос илгээнэ.",
    switchText: "Нууц үгээ санаж байна уу?", switchBtn: "Нэвтрэх"
  },
  recovery: {
    title: "Шинэ нууц үг", submit: "Нууц үг хадгалах",
    subtitle: "Шинэ нууц үгээ оруулна уу.",
    switchText: "", switchBtn: ""
  }
};

function setAuthMode(mode) {
  authMode = mode;
  const text = AUTH_TEXT[mode];
  $("#auth-title").textContent = text.title;
  $("#auth-subtitle").textContent = text.subtitle;
  $("#auth-submit").textContent = text.submit;
  $("#auth-switch-text").textContent = text.switchText;
  $("#auth-switch-btn").textContent = text.switchBtn;
  $("#auth-switch-row").hidden = mode === "recovery";

  // Show only the fields each mode needs
  $("#auth-name-field").hidden = mode !== "signup";
  $("#auth-email-field").hidden = mode === "recovery";
  $("#auth-password-field").hidden = mode === "forgot";
  $("#auth-password2-field").hidden = mode !== "recovery";
  $("#auth-forgot-row").hidden = mode !== "signin";
  $("#auth-password-label").textContent = mode === "recovery" ? "Шинэ нууц үг" : "Нууц үг";
  $("#auth-password").autocomplete = mode === "signin" ? "current-password" : "new-password";
  setAuthMessage("");
}

function friendlyAuthError(error) {
  const text = (error.message || "").toLowerCase();
  if (text.includes("invalid login")) return "Имэйл эсвэл нууц үг буруу байна.";
  if (text.includes("already registered")) return "Энэ имэйлээр бүртгэл аль хэдийн үүссэн байна. Нэвтэрч үзнэ үү.";
  if (text.includes("not confirmed")) return "Эхлээд имэйлээ баталгаажуулна уу. Имэйл хайрцгаа шалгана уу.";
  if (text.includes("rate limit")) return "Хэт олон оролдлого хийлээ. Нэг минут хүлээгээд дахин оролдоно уу.";
  if (text.includes("at least")) return "Нууц үг дор хаяж 6 тэмдэгттэй байх ёстой.";
  if (text.includes("different from the old")) return "Шинэ нууц үг хуучнаасаа өөр байх ёстой.";
  if (text.includes("session missing")) return "Холбоосын хугацаа дууссан байна. Нууц үг сэргээх хүсэлтийг дахин илгээнэ үү.";
  return error.message || "Алдаа гарлаа. Дахин оролдоно уу.";
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const name = $("#auth-name").value.trim();
  const email = $("#auth-email").value.trim();
  const password = $("#auth-password").value;
  const password2 = $("#auth-password2").value;

  // Basic checks before we contact the server
  if (authMode === "signup" && !name) return setAuthMessage("Бүтэн нэрээ оруулна уу.");
  if (authMode !== "recovery" && !email.includes("@")) return setAuthMessage("Зөв имэйл хаяг оруулна уу.");
  if (authMode !== "forgot" && password.length < 6) return setAuthMessage("Нууц үг дор хаяж 6 тэмдэгттэй байх ёстой.");
  if (authMode === "recovery" && password !== password2) return setAuthMessage("Нууц үгнүүд таарахгүй байна.");

  setAuthMessage("");
  loginAttempted = true;
  const button = $("#auth-submit");
  button.disabled = true;
  button.textContent = "Түр хүлээнэ үү…";

  try {
    if (authMode === "signup") {
      // full_name is picked up by the database trigger that creates the profile
      const { data, error } = await db.auth.signUp({ email, password, options: { data: { full_name: name } } });
      if (error) throw error;
      if (!data.session) {
        // Email confirmation is switched on in Supabase, so they must confirm first
        setAuthMode("signin");
        setAuthMessage("Бүртгэл үүслээ. Имэйлээ баталгаажуулаад дараа нь нэвтэрнэ үү.", "info");
      }
      // If a session came back, onAuthStateChange (section 11) takes them to the dashboard

    } else if (authMode === "forgot") {
      // Supabase emails a link that opens this login page again (see the "recovery" mode)
      const redirectTo = new URL("login.html", window.location.href).href;
      const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
      setAuthMessage("Хэрэв энэ имэйл бүртгэлтэй бол нууц үг сэргээх холбоос илгээгдлээ. Имэйлээ шалгана уу.", "info");

    } else if (authMode === "recovery") {
      // The reset link signs the user in temporarily so Supabase can update the password.
      const { error } = await db.auth.updateUser({ password });
      if (error) throw error;

      // Stay on the login page instead of redirecting with the temporary recovery session.
      // That session can trigger auth-state redirects and cause a login/dashboard loop.
      recoveryMode = false;
      passwordResetComplete = true;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      $("#auth-password").value = "";
      $("#auth-password2").value = "";
      setAuthMode("signin");
      setAuthMessage("Нууц үг шинэчлэгдлээ. Шинэ нууц үгээрээ нэвтэрнэ үү.", "info");

    } else {
      // A deliberate sign-in should be allowed to navigate to the dashboard.
      passwordResetComplete = false;
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    setAuthMessage(friendlyAuthError(error));
  } finally {
    button.disabled = false;
    button.textContent = AUTH_TEXT[authMode].submit;
  }
}

async function signOut() {
  // 1) Ask the server to end the session, but never wait more than 2 seconds for it
  try {
    await Promise.race([db.auth.signOut(), new Promise(resolve => setTimeout(resolve, 2000))]);
  } catch (e) { /* ignore: step 2 still logs us out of this browser */ }

  // 2) Remove the saved login from this browser by hand. This works even if step 1 got stuck.
  forgetSavedLogin();
  window.location.replace("login.html");
}

function forgetSavedLogin() {
  try {
    Object.keys(localStorage)
      .filter(key => key.startsWith("sb-") && key.includes("-auth-token"))
      .forEach(key => localStorage.removeItem(key));
  } catch (e) { /* storage not available */ }
}

function withTimeout(promise, ms) {
  const timer = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("Сервер хариу өгсөнгүй. Интернэт холболтоо шалгана уу.")), ms));
  return Promise.race([promise, timer]);
}

function goTo(url) {
  if (redirecting) return;
  let info = { count: 0, time: Date.now() };
  try { info = JSON.parse(sessionStorage.getItem("aquatrack_redirects")) || info; } catch (e) { /* ignore */ }
  if (Date.now() - info.time > 15000) info = { count: 0, time: Date.now() };
  info.count += 1;
  try { sessionStorage.setItem("aquatrack_redirects", JSON.stringify(info)); } catch (e) { /* ignore */ }

  if (info.count > 4) { showRedirectLoop(url); return; }
  redirecting = true;
  window.location.replace(url);
}

function showRedirectLoop(url) {
  const message = `Хуудас дахин дахин шилжээд байна (${window.location.pathname} → ${url}). ` +
    `Supabase тохиргоо: ${supabaseConfigured ? "орсон" : "ороогүй"}. ` +
    `Бүх файл (login.html, index.html, script.js, supabase-config.js гэх мэт) хуучин хавтастай хамт байрлаж, deploy хийгдсэн эсэхийг шалгаад, ` +
    `хөтчийн сайтын өгөгдлийг (site data) цэвэрлэж дахин оролдоно уу.`;
  if (PAGE === "login") setAuthMessage(message);
  else showStartError(message);
}

function showStartError(message) {
  $("#loading-screen").innerHTML = `
    <span class="brand-mark">${icon("alert")}</span>
    <p style="max-width:420px;text-align:center;padding:0 16px">${esc(message)}</p>
    <div class="quick-actions">
      <button class="btn btn-primary" type="button" data-action="reload">Дахин оролдох</button>
      <button class="btn btn-secondary" type="button" data-action="sign-out">Гарах</button>
    </div>`;
}

async function startApp(user) {
  if (activeUserId === user.id) return;     // already running for this user
  activeUserId = user.id;
  currentUserId = user.id;

  try {
    await withTimeout(loadData(), 15000);
  } catch (error) {
    return showStartError(`Мэдээлэл ачаалж чадсангүй: ${friendlyDbError(error)} schema.sql болон migration файлуудыг ажиллуулсан эсэхээ шалгана уу.`);
  }
  if (!currentUser()) {
    // Signed in, but no profile row exists (the sign-up trigger from schema.sql is missing)
    return failStart("Таны профайл олдсонгүй. schema.sql бүрэн ажилласан эсэхийг шалгана уу.");
  }
  // Enforce page access even when a user types a URL manually.
  const role = currentUser().role;
  if ((PAGES[PAGE].adminOnly && role !== "admin") ||
      (PAGES[PAGE].staffOrAdminOnly && !["staff", "admin"].includes(role)) ||
      (PAGES[PAGE].userOrAdminOnly && !["user", "admin"].includes(role))) {
    goTo("index.html");
    return;
  }

  try {
    renderAll();
    applyPurifierFromUrl();
    $("#loading-screen").hidden = true;
    $("#app").hidden = false;
    if (PAGE === "locations") loadGoogleMap();
  } catch (error) {
    console.error(error);
    showStartError(`Хуудсыг зурахад алдаа гарлаа: ${error.message}`);
  }
}

async function failStart(message) {
  try { sessionStorage.setItem("aquatrack_login_message", message); } catch (e) { /* ignore */ }
  forgetSavedLogin();
  goTo("login.html");
}

/* ---------- 4. Data access layer (all Supabase queries live here) ---------- */

function check(result) {
  if (result.error) throw result.error;
  return result.data;
}

function friendlyDbError(error) {
  if (error.code === "23505") return "Энэ цэвэршүүлэгчид нээлттэй хүсэлт аль хэдийн байна.";
  if (error.code === "42501" || error.code === "PGRST116") {
    return "Энэ өөрчлөлтийг хийх боломжгүй. Таны эрх хүрэхгүй эсвэл өөр хүн аль хэдийн шинэчилсэн байж магадгүй.";
  }
  return error.message || "Алдаа гарлаа. Дахин оролдоно уу.";
}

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
    activity: check(activity),
    locations: []
  };
  // Location submissions are an optional feature until location-migration.sql is applied.
  try {
    const locations = await db.from("location_submissions").select("*").order("created_at", { ascending: false });
    if (!locations.error) state.locations = locations.data || [];
  } catch (error) { console.warn("Location submissions are not configured yet.", error); }
}

async function refreshData() {
  try {
    await loadData();
    const role = currentUser().role;
    if ((PAGES[PAGE].adminOnly && role !== "admin") ||
        (PAGES[PAGE].staffOrAdminOnly && !["staff", "admin"].includes(role)) ||
        (PAGES[PAGE].userOrAdminOnly && !["user", "admin"].includes(role))) {
      goTo("index.html");
      return;
    }
    renderAll();
  } catch (error) {
    console.warn("Could not refresh data.", error);
  }
}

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

async function assignPurifier(purifierId, userId) {
  return check(await db.from("purifiers").update({ assigned_user_id: userId }).eq("id", purifierId).select().single());
}

/* ---------- 5. Small helpers, dialog & toast ---------- */
const $ = (selector, root = document) => root.querySelector(selector);

function on(selector, eventName, handler) {
  const element = $(selector);
  if (element) element.addEventListener(eventName, handler);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function icon(name) {
  return `<svg class="icon"><use href="#i-${name}"></use></svg>`;
}

function nowIso() { return new Date().toISOString(); }

const pad = number => String(number).padStart(2, "0");

function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function timeAgo(iso) {
  const minutes = Math.round((Date.now() - new Date(iso)) / 60000);
  if (minutes < 1) return "дөнгөж сая";
  if (minutes < 60) return `${minutes} минутын өмнө`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} цагийн өмнө`;
  return `${Math.floor(hours / 24)} өдрийн өмнө`;
}

function formatDuration(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} мин`;
  const hours = minutes / 60;
  if (hours < 24) return `${hours.toFixed(1)} цаг`;
  return `${(hours / 24).toFixed(1)} өдөр`;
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

const hasRole = (...roles) => Boolean(currentUser()) && roles.includes(currentUser().role);
const canReplace = () => hasRole("staff");
const canVerify = () => hasRole("admin");
const canAddPurifier = () => hasRole("staff", "admin");

function roleMessage(who) {
  return `Зөвхөн ${who} энэ үйлдлийг хийх эрхтэй. Таны эрх: ${ROLE_LABELS[currentUser().role]}.`;
}

function requireRole(isAllowed, message) {
  if (!isAllowed) showToast(message, "error");
  return isAllowed;
}

function badge(status) {
  return `<span class="badge ${BADGE_CLASS[status]}">${STATUS_LABELS[status]}</span>`;
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = icon(type === "error" ? "alert" : "check") + `<span>${esc(message)}</span>`;
  $("#toast-stack").appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

function openDialog({ title, body, confirmText = null, confirmClass = "btn-primary", onConfirm = null }) {
  $("#dialog-content").innerHTML = `
    <div class="dialog-head">
      <h2>${esc(title)}</h2>
      <button class="icon-btn" type="button" data-dialog-close aria-label="Хаах">${icon("x")}</button>
    </div>
    <div class="dialog-body">${body}</div>
    <div class="dialog-actions">
      <button class="btn btn-secondary" type="button" data-dialog-close>${confirmText ? "Цуцлах" : "Хаах"}</button>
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

function latestEvent(request) {
  if (request.status === "verified") return { label: "Баталгаажуулсан", iso: request.verified_at, by: request.verified_by };
  if (request.status === "rejected") return { label: "Татгалзсан", iso: request.verified_at, by: request.verified_by };
  if (request.status === "awaiting_verification") return { label: "Сольсон", iso: request.replaced_at, by: request.replaced_by };
  return { label: "Мэдээлсэн", iso: request.reported_at, by: request.reported_by };
}

function isUrgent(request) {
  const hoursOpen = (Date.now() - new Date(request.reported_at)) / 3600000;
  return request.status !== "awaiting_verification" && isOpen(request) && hoursOpen > URGENT_AFTER_HOURS;
}

function requestItemHtml(request, { highlightUrgent = false, showDetails = false, actionHtml = "" } = {}) {
  const purifier = getPurifier(request.purifier_id);
  const event = latestEvent(request);
  let details = "";
  if (showDetails) {
    if (request.description) details += `<div class="list-item-meta">${esc(request.description)}</div>`;
    if (request.status === "rejected") {
      details += `<div class="list-item-meta">Татгалзсан шалтгаан: ${esc(request.verification_notes)}</div>`;
    }
  }
  return `
    <div class="list-item ${highlightUrgent && isUrgent(request) ? "urgent" : ""}">
      <div class="list-item-main">
        <div class="list-item-title">${esc(request.id)} · ${esc(purifier.name)}</div>
        <div class="list-item-meta">${esc(purifier.facility)} – ${esc(purifier.location)}</div>
        <div class="list-item-meta" title="${timeAgo(event.iso)}">${event.label}: ${formatDateTime(event.iso)} · ${esc(profileName(event.by))}</div>
        ${details}
      </div>
      <div class="list-item-side">${badge(request.status)}${actionHtml}</div>
    </div>`;
}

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
  renderShell();
  renderBadges();
  const pageRenderers = {
    dashboard: renderDashboard,
    purifiers: renderPurifiers,
    requests: () => { renderRequestForm(); renderRequestList(); },
    verification: renderVerification,
    history: renderHistory,
    users: renderUsers,
    locations: renderLocations
  };
  pageRenderers[PAGE]();
}

function renderBadges() {
  const needsAttention = state.requests.filter(r => r.status === "needs_replacement" || r.status === "rejected").length;
  const awaiting = state.requests.filter(r => r.status === "awaiting_verification").length;
  setCountBadge("#nav-badge-requests", needsAttention);
  setCountBadge("#nav-badge-verification", awaiting);
  setCountBadge("#notification-count", needsAttention + awaiting);
}

function setCountBadge(selector, count) {
  const element = $(selector);
  if (!element) return;
  element.textContent = count;
  element.hidden = count === 0;
}

function renderDashboard() {
  const countStatus = status => state.purifiers.filter(p => p.status === status).length;
  $("#stats-grid").innerHTML = [
    { label: "Нийт цэвэршүүлэгч",          value: state.purifiers.length,              iconName: "purifier", tone: "blue" },
    { label: "Солих шаардлагатай",         value: countStatus("needs_replacement"),     iconName: "alert",    tone: "amber" },
    { label: "Баталгаажуулалт хүлээж буй", value: countStatus("awaiting_verification"), iconName: "shield",   tone: "violet" },
    { label: "Ашиглахад бэлэн",            value: countStatus("ready"),                 iconName: "check",    tone: "green" }
  ].map(statCardHtml).join("");

  const recent = [...state.requests].sort((a, b) => new Date(b.reported_at) - new Date(a.reported_at)).slice(0, 5);
  $("#recent-requests").innerHTML = recent.map(r => requestItemHtml(r)).join("") || emptyHtml("Хүсэлт одоогоор алга.");

  const urgent = state.requests
    .filter(r => r.status === "needs_replacement" || r.status === "rejected")
    .sort((a, b) => new Date(a.reported_at) - new Date(b.reported_at))
    .slice(0, 5);
  $("#urgent-requests").innerHTML = urgent.map(r => requestItemHtml(r, { highlightUrgent: true, showDetails: true })).join("")
    || emptyHtml("Хүлээгдэж буй зүйл алга. Бүх цэвэршүүлэгч савтай байна.");

  $("#activity-feed").innerHTML = state.activity.slice(0, 8).map(a => `
    <li>
      <span class="feed-dot dot-${a.tone}"></span>
      <span class="feed-text">${esc(a.text)}</span>
      <span class="feed-time">${timeAgo(a.at)}</span>
    </li>`).join("") || `<li>${emptyHtml("Үйл ажиллагаа одоогоор алга.")}</li>`;
}

function renderPurifiers() {
  fillSelect("#purifier-facility-filter", facilityOptions(), "Бүх байгууллага");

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
      <td data-label="Нэр">${esc(p.name)}</td>
      <td data-label="Байгууллага">${esc(p.facility)}</td>
      <td data-label="Байршил">${esc(p.location)}</td>
      <td data-label="Хариуцагч">${esc(profileName(p.assigned_user_id))}</td>
      <td data-label="Төлөв">${badge(p.status)}</td>
      <td data-label="Сүүлд солисон">${formatDate(p.last_replacement_at)}</td>
      <td class="row-actions">
        ${p.status === "ready" ? `<a class="btn btn-secondary btn-sm" href="requests.html?purifier=${encodeURIComponent(p.id)}">Мэдээлэх</a>` : ""}
        <button class="btn btn-secondary btn-sm" type="button" data-action="view-purifier" data-id="${esc(p.id)}">Харах</button>
        <button class="btn btn-secondary btn-sm" type="button" data-action="assign-purifier" data-id="${esc(p.id)}">Хариуцагч</button>
      </td>
    </tr>`).join("");
  $("#purifier-empty").hidden = matches.length > 0;
}

function renderRequestForm() {
  const select = $("#request-purifier");
  const previous = select.value;
  select.innerHTML = `<option value="">Цэвэршүүлэгч сонгох…</option>` + state.purifiers.map(p => {
    const open = getOpenRequestForPurifier(p.id);
    return `<option value="${esc(p.id)}" ${open ? "disabled" : ""}>${esc(p.id)} – ${esc(p.name)} (${esc(p.facility)})${open ? " – хүсэлт нээлттэй" : ""}</option>`;
  }).join("");
  select.value = previous;
  $("#request-reporter-name").textContent = currentUser().full_name;
}

function applyPurifierFromUrl() {
  const select = $("#request-purifier");
  const id = new URLSearchParams(window.location.search).get("purifier");
  if (select && id && getPurifier(id) && !getOpenRequestForPurifier(id)) {
    select.value = id;
    select.focus();
  }
}

function renderRequestList() {
  const filter = $("#request-status-filter").value;
  const requests = state.requests
    .filter(r => filter === "all" || (filter === "open" ? isOpen(r) : r.status === filter))
    .sort((a, b) => new Date(b.reported_at) - new Date(a.reported_at));

  $("#request-list").innerHTML = requests.map(r => {
    const needsBottle = r.status === "needs_replacement" || r.status === "rejected";
    const action = needsBottle && canReplace()
      ? `<button class="btn btn-primary btn-sm" type="button" data-action="mark-replaced" data-id="${esc(r.id)}">Сольсон гэж тэмдэглэх</button>` : "";
    return requestItemHtml(r, { showDetails: true, highlightUrgent: true, actionHtml: action });
  }).join("") || emptyHtml("Энэ шүүлтэд тохирох хүсэлт алга.");
}

function renderVerification() {
  const banner = $("#verification-role-banner");
  if (canVerify()) {
    banner.className = "role-banner is-allowed";
    banner.innerHTML = `${icon("shield")}<span>Та админ тул солилтыг зөвшөөрөх эсвэл татгалзах боломжтой.</span>`;
  } else {
    banner.className = "role-banner is-blocked";
    banner.innerHTML = `${icon("info")}<span>Зөвхөн админ солилтыг зөвшөөрөх, татгалзах эрхтэй. Таны эрх: ${esc(ROLE_LABELS[currentUser().role])}.</span>`;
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
          <dt>Цэвэршүүлэгч</dt><dd>${esc(p.id)} · ${esc(p.name)}</dd>
          <dt>Байршил</dt><dd>${esc(p.facility)} – ${esc(p.location)}</dd>
          <dt>Солигч</dt><dd>${esc(profileName(r.replaced_by))}</dd>
          <dt>Солисон цаг</dt><dd>${formatDateTime(r.replaced_at)}</dd>
          <dt>Тэмдэглэл</dt><dd>${esc(r.replacement_notes || "Тэмдэглэл алга")}</dd>
        </dl>
        <div class="verify-actions">
          <button class="btn btn-danger" type="button" data-action="reject" data-id="${esc(r.id)}">Татгалзах</button>
          <button class="btn btn-success" type="button" data-action="approve" data-id="${esc(r.id)}">Зөвшөөрөх</button>
        </div>
      </div>`;
  }).join("") || `<div class="card">${emptyHtml("Баталгаажуулалт хүлээж буй солилт алга.")}</div>`;
}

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
  fillSelect("#history-facility", facilityOptions(), "Бүх байгууллага");
  fillSelect("#history-purifier", state.purifiers.map(p => ({ value: p.id, label: `${p.id} – ${p.name}` })), "Бүх цэвэршүүлэгч");

  const records = getFilteredHistory();

  // Statistics are calculated from the filtered records
  const verifiedCount = records.filter(r => r.status === "verified").length;
  const rate = records.length ? Math.round((verifiedCount / records.length) * 100) + "%" : "—";
  const totalMs = records.reduce((sum, r) => sum + (new Date(r.replaced_at) - new Date(r.reported_at)), 0);
  const average = records.length ? formatDuration(totalMs / records.length) : "—";

  $("#history-stats").innerHTML = [
    { label: "Нийт солилт",                value: records.length, iconName: "history",  tone: "blue" },
    { label: "Баталгаажуулалтын хувь",     value: rate,           iconName: "shield",   tone: "green" },
    { label: "Солих дундаж хугацаа",       value: average,        iconName: "activity", tone: "violet" }
  ].map(statCardHtml).join("");

  $("#history-table-body").innerHTML = records.map(r => {
    const p = getPurifier(r.purifier_id);
    return `
      <tr>
        <td class="id-cell" data-label="Хүсэлт">${esc(r.id)}</td>
        <td data-label="Цэвэршүүлэгч"><div>${esc(p.name)}<span class="cell-sub">${esc(p.id)} · ${esc(p.facility)}, ${esc(p.location)}</span></div></td>
        <td data-label="Мэдээлэгч">${esc(profileName(r.reported_by))}</td>
        <td data-label="Солигч">${esc(profileName(r.replaced_by))}</td>
        <td data-label="Баталгаажуулагч">${esc(profileName(r.verified_by))}</td>
        <td data-label="Мэдээлсэн">${formatDateTime(r.reported_at)}</td>
        <td data-label="Сольсон">${formatDateTime(r.replaced_at)}</td>
        <td data-label="Шийдвэрлэсэн">${formatDateTime(r.verified_at)}</td>
        <td data-label="Төлөв">${badge(r.status)}</td>
      </tr>`;
  }).join("");
  $("#history-empty").hidden = records.length > 0;
}

function renderUsers() {
  $("#users-table-body").innerHTML = [...state.profiles]
    .sort((a, b) => a.full_name.localeCompare(b.full_name))
    .map(profile => {
      const isSelf = profile.id === currentUserId;
      const options = Object.entries(ROLE_LABELS)
        .map(([value, label]) => `<option value="${value}" ${profile.role === value ? "selected" : ""}>${label}</option>`)
        .join("");
      return `
        <tr>
          <td data-label="Нэр"><div>${esc(profile.full_name)}${isSelf ? '<span class="cell-sub">Энэ бол та</span>' : ""}</div></td>
          <td data-label="Имэйл">${esc(profile.email || "—")}</td>
          <td data-label="Эрх">
            <select class="role-select" data-user-id="${profile.id}" aria-label="${esc(profile.full_name)}-ийн эрх"
              ${isSelf ? 'disabled title="Өөрийн эрхийг өөрчлөх боломжгүй"' : ""}>${options}</select>
          </td>
          <td data-label="Бүртгүүлсэн">${formatDate(profile.created_at)}</td>
        </tr>`;
    }).join("");
}

/* ---------- Location submission and admin review ---------- */
function renderLocations() {
  const admin = currentUser().role === "admin";
  const formPanel = $("#location-form-panel");
  const reviewPanel = $("#location-review-panel");
  if (formPanel) formPanel.hidden = admin;
  if (reviewPanel) reviewPanel.hidden = !admin;

  if (admin) {
    const rows = state.locations;
    $("#location-review-list").innerHTML = rows.map(item => {
      const statusText = item.status === "approved" ? "Батлагдсан" : item.status === "rejected" ? "Татгалзсан" : "Хүлээгдэж буй";
      const badgeClass = item.status === "approved" ? "badge-verified" : item.status === "rejected" ? "badge-needs" : "badge-awaiting";
      return `<article class="card location-review-card">
        <div class="verify-head"><h2>${esc(profileName(item.user_id))}</h2><span class="badge ${badgeClass}">${statusText}</span></div>
        <p class="list-item-meta">Илгээсэн: ${formatDateTime(item.created_at)} · ${Number(item.latitude).toFixed(6)}, ${Number(item.longitude).toFixed(6)}</p>
        <p>${esc(item.details || "Нэмэлт мэдээлэл оруулаагүй.")}</p>
        <p><a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${encodeURIComponent(item.latitude)},${encodeURIComponent(item.longitude)}">Google Maps дээр харах ↗</a></p>
        ${item.review_note ? `<p class="list-item-meta">Админы тайлбар: ${esc(item.review_note)}</p>` : ""}
        ${item.status === "pending" ? `<div class="verify-actions"><button class="btn btn-danger" type="button" data-action="reject-location" data-id="${esc(item.id)}">Татгалзах</button><button class="btn btn-success" type="button" data-action="approve-location" data-id="${esc(item.id)}">Батлах</button></div>` : ""}
      </article>`;
    }).join("") || `<div class="card">${emptyHtml("Одоогоор байршлын хүсэлт алга.")}</div>`;
    return;
  }

  const mine = state.locations.filter(item => item.user_id === currentUserId);
  const pending = mine.find(item => item.status === "pending");
  const latest = mine[0];
  const statusEl = $("#location-current-status");
  if (statusEl) {
    statusEl.innerHTML = pending
      ? `<div class="role-banner is-blocked">Таны байршлын хүсэлт админы баталгаажуулалтыг хүлээж байна.</div>`
      : latest?.status === "approved"
        ? `<div class="role-banner is-allowed">Таны байршил батлагдсан. Шинэ байршил илгээвэл дахин баталгаажуулна.</div>`
        : latest?.status === "rejected"
          ? `<div class="role-banner is-blocked">Сүүлийн хүсэлт татгалзсан. Та байршлаа засаж дахин илгээж болно.${latest.review_note ? ` <br>Шалтгаан: ${esc(latest.review_note)}` : ""}</div>`
          : "";
  }
  const submitButton = $("#location-submit");
  if (submitButton) submitButton.disabled = Boolean(pending);
  const latestDetails = $("#location-latest-details");
  if (latestDetails && latest && latest.status !== "pending") {
    latestDetails.innerHTML = `<p class="list-item-meta">Сүүлийн хүсэлт: ${formatDateTime(latest.created_at)} · ${Number(latest.latitude).toFixed(5)}, ${Number(latest.longitude).toFixed(5)}</p>`;
  }
}

function loadGoogleMap() {
  const mapElement = $("#location-map");
  if (!mapElement || currentUser().role === "admin" || locationMap) return;
  if (typeof GOOGLE_MAPS_API_KEY === "undefined" || !GOOGLE_MAPS_API_KEY || GOOGLE_MAPS_API_KEY.includes("PASTE_")) {
    mapElement.innerHTML = `<div class="map-unconfigured"><strong>Google Maps тохируулаагүй байна.</strong><p>maps-config.js файлд Google Maps JavaScript API key нэмнэ үү.</p></div>`;
    return;
  }
  window.initAquaTrackMap = function () {
    const start = { lat: 47.9184, lng: 106.9177 };
    locationMap = new google.maps.Map(mapElement, { center: start, zoom: 12, mapTypeControl: false, streetViewControl: false, fullscreenControl: true });
    locationMarker = null;
    const setPosition = position => {
      selectedLocation = { latitude: position.lat(), longitude: position.lng() };
      if (!locationMarker) locationMarker = new google.maps.Marker({ map: locationMap, position, draggable: true, title: "Таны сонгосон байршил" });
      else locationMarker.setPosition(position);
      $("#location-coordinates").textContent = `${selectedLocation.latitude.toFixed(6)}, ${selectedLocation.longitude.toFixed(6)}`;
      $("#location-coordinates-value").value = `${selectedLocation.latitude},${selectedLocation.longitude}`;
    };
    locationMap.addListener("click", event => setPosition(event.latLng));
    locationMap.addListener("click", () => { if (locationMarker && !locationMarker.__dragBound) { locationMarker.addListener("dragend", event => setPosition(event.latLng)); locationMarker.__dragBound = true; } });
  };
  const script = document.createElement("script");
  script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_API_KEY)}&callback=initAquaTrackMap&loading=async`;
  script.async = true;
  script.onerror = () => { mapElement.innerHTML = `<div class="map-unconfigured">Google Maps ачаалж чадсангүй. API key болон billing тохиргоогоо шалгана уу.</div>`; };
  document.head.appendChild(script);
}

async function handleLocationSubmit(event) {
  event.preventDefault();
  if (currentUser().role === "admin") return;
  const details = $("#location-details").value.trim();
  if (!selectedLocation) { showToast("Газрын зураг дээр байршлаа сонгоно уу.", "error"); return; }
  const button = $("#location-submit");
  button.disabled = true;
  try {
    const result = await db.from("location_submissions").insert({
      user_id: currentUserId,
      latitude: selectedLocation.latitude,
      longitude: selectedLocation.longitude,
      details: details || null,
      status: "pending"
    }).select().single();
    check(result);
    await refreshData();
    $("#location-details").value = "";
    showToast("Байршлын хүсэлт админ руу илгээгдлээ.");
  } catch (error) {
    showToast(friendlyDbError(error), "error");
  } finally {
    button.disabled = false;
    renderLocations();
  }
}

async function reviewLocation(id, status) {
  if (currentUser().role !== "admin") { showToast("Зөвхөн админ байршил баталгаажуулна.", "error"); return; }
  const item = state.locations.find(location => String(location.id) === String(id));
  if (!item || item.status !== "pending") return;
  let note = "";
  if (status === "rejected") {
    note = window.prompt("Татгалзсан шалтгаан (заавал биш):", "") || "";
  }
  try {
    check(await db.from("location_submissions").update({
      status,
      reviewed_by: currentUserId,
      reviewed_at: nowIso(),
      review_note: note.trim() || null
    }).eq("id", id).eq("status", "pending").select().single());
    await refreshData();
    showToast(status === "approved" ? "Байршлыг баталгаажууллаа." : "Байршлын хүсэлтээс татгалзлаа.");
  } catch (error) { showToast(friendlyDbError(error), "error"); }
}

/* ---------- 8. Request actions ---------- */
async function handleRequestSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const select = $("#request-purifier");
  const purifier = getPurifier(select.value);
  setFieldError(select, "");

  if (!purifier || (currentUser().role === "user" && purifier.assigned_user_id !== currentUserId)) {
    setFieldError(select, "Зөвхөн өөрт тань хуваарилсан цэвэршүүлэгчийн хүсэлт илгээх боломжтой.");
    return;
  }
  const existing = getOpenRequestForPurifier(purifier.id);
  if (existing) {
    setFieldError(select, `${purifier.id} цэвэршүүлэгчид нээлттэй хүсэлт (${existing.id}) аль хэдийн байна.`);
    return;
  }

  const button = $("button[type='submit']", form);
  button.disabled = true;
  try {
    const request = await insertRequest(purifier.id, $("#request-description").value.trim());
    await refreshData();
    form.reset();
    showToast(`${request.id} хүсэлт үүслээ: ${purifier.name}.`);
  } catch (error) {
    showToast(friendlyDbError(error), "error");
    await refreshData();
  } finally {
    button.disabled = false;
  }
}

function openMarkReplaced(requestId) {
  if (!requireRole(canReplace(), roleMessage("засвар үйлчилгээний ажилтан"))) return;
  const purifier = getPurifier(getRequest(requestId).purifier_id);

  openDialog({
    title: "Сав солисон гэж тэмдэглэх",
    body: `
      <p><strong>${esc(purifier.name)}</strong> · ${esc(purifier.facility)} – ${esc(purifier.location)}</p>
      <p class="list-item-meta">Солигч: ${esc(currentUser().full_name)} (одоо бүртгэгдэнэ).</p>
      <div class="field" style="margin-top:14px">
        <label for="replace-notes">Тэмдэглэл <span class="optional">(заавал биш)</span></label>
        <textarea id="replace-notes" rows="3" placeholder="Жишээ: 19 литрийн шинэ сав суулгаж, цоргыг зайлсан."></textarea>
        <span class="field-error"></span>
      </div>`,
    confirmText: "Сольсон гэж тэмдэглэх",
    async onConfirm() {
      const notes = $("#replace-notes").value.trim();
      await updateRequest(requestId, {
        status: "awaiting_verification",
        replaced_by: currentUserId,
        replaced_at: nowIso(),
        replacement_notes: notes || null,
        // Clear any earlier rejection so the admin sees a fresh submission
        verified_by: null, verified_at: null, verification_notes: null
      });
      await refreshData();
      showToast(`${purifier.name} баталгаажуулалт хүлээж байна.`);
    }
  });
}

/* ---------- 9. Verification actions ---------- */

function openApprove(requestId) {
  if (!requireRole(canVerify(), roleMessage("админ"))) return;
  const request = getRequest(requestId);
  const purifier = getPurifier(request.purifier_id);

  openDialog({
    title: "Солилтыг зөвшөөрөх",
    body: `<p><strong>${esc(purifier.name)}</strong> (${esc(purifier.location)}) цэвэршүүлэгчийн шинэ савыг зөв суулгасныг баталгаажуулна уу.</p>
           <p class="list-item-meta">Цэвэршүүлэгч «Ашиглахад бэлэн» төлөвт шилжинэ.</p>`,
    confirmText: "Зөвшөөрөх",
    confirmClass: "btn-success",
    async onConfirm() {
      await updateRequest(requestId, {
        status: "verified",
        verified_by: currentUserId,
        verified_at: nowIso(),
        verification_notes: "Зөвшөөрсөн"
      });
      await refreshData();
      showToast(`${purifier.name} ашиглахад бэлэн боллоо.`);
    }
  });
}

function openReject(requestId) {
  if (!requireRole(canVerify(), roleMessage("админ"))) return;
  const request = getRequest(requestId);
  const purifier = getPurifier(request.purifier_id);

  openDialog({
    title: "Солилтоос татгалзах",
    body: `
      <p><strong>${esc(purifier.name)}</strong> цэвэршүүлэгчийн солилтод юу буруу байгааг тайлбарлана уу. Ажилтан энэ шалтгааныг харна.</p>
      <div class="field" style="margin-top:14px">
        <label for="reject-reason">Шалтгаан</label>
        <textarea id="reject-reason" rows="3"></textarea>
        <span class="field-error"></span>
      </div>`,
    confirmText: "Татгалзах",
    confirmClass: "btn-danger",
    async onConfirm() {
      const reasonInput = $("#reject-reason");
      const reason = reasonInput.value.trim();
      if (!reason) {
        setFieldError(reasonInput, "Ажилтан юуг засахыг мэдэхийн тулд шалтгаанаа бичнэ үү.");
        return false;                       // keep the dialog open
      }
      await updateRequest(requestId, {
        status: "rejected",
        verified_by: currentUserId,
        verified_at: nowIso(),
        verification_notes: reason
      });
      await refreshData();
      showToast(`Солилтоос татгалзлаа. ${purifier.name} анхаарал шаардлагатай.`, "error");
    }
  });
}

/* ---------- 10. Purifier, notification and user actions ---------- */
function openAddPurifier() {
  if (!requireRole(canAddPurifier(), roleMessage("засвар үйлчилгээний ажилтан болон админ"))) return;
  const facilityList = [...new Set(state.purifiers.map(p => p.facility))]
    .map(f => `<option value="${esc(f)}"></option>`).join("");

  openDialog({
    title: "Цэвэршүүлэгч нэмэх",
    body: `
      <div class="field"><label for="new-name">Нэр</label>
        <input type="text" id="new-name" placeholder="Жишээ: Лабораторийн цэвэршүүлэгч"><span class="field-error"></span></div>
      <div class="field"><label for="new-facility">Байгууллага</label>
        <input type="text" id="new-facility" list="facility-list" placeholder="Сонгох эсвэл бичих">
        <datalist id="facility-list">${facilityList}</datalist><span class="field-error"></span></div>
      <div class="field"><label for="new-location">Тодорхой байршил</label>
        <input type="text" id="new-location" placeholder="Жишээ: 204 тоот өрөө, үүдний хажууд"><span class="field-error"></span></div>
      <div class="field"><label for="new-assigned-user">Хариуцах хэрэглэгч</label>
        <select id="new-assigned-user"><option value="">Хэрэглэгч сонгох…</option>${state.profiles.filter(profile => profile.role === "user").map(profile => `<option value="${esc(profile.id)}">${esc(profile.full_name)} · ${esc(profile.email || "имэйлгүй")}</option>`).join("")}</select><span class="field-error"></span></div>`,
    confirmText: "Нэмэх",
    async onConfirm() {
      const nameInput = $("#new-name");
      const facilityInput = $("#new-facility");
      const locationInput = $("#new-location");
      const assignedInput = $("#new-assigned-user");
      let valid = true;

      [[nameInput, "Цэвэршүүлэгчийн нэрийг оруулна уу."],
       [facilityInput, "Байгууллагын нэрийг оруулна уу."],
       [locationInput, "Байршлыг оруулна уу."],
       [assignedInput, "Хариуцах хэрэглэгчийг сонгоно уу."]].forEach(([input, message]) => {
        const missing = input.value.trim() === "";
        setFieldError(input, missing ? message : "");
        if (missing) valid = false;
      });
      if (!valid) { showToast("Тодруулсан талбаруудыг бөглөнө үү.", "error"); return false; }

      const duplicate = state.purifiers.some(p =>
        p.facility.toLowerCase() === facilityInput.value.trim().toLowerCase() &&
        p.location.toLowerCase() === locationInput.value.trim().toLowerCase());
      if (duplicate) {
        setFieldError(locationInput, "Энэ байршилд цэвэршүүлэгч аль хэдийн бүртгэгдсэн байна.");
        showToast("Энэ байршилд цэвэршүүлэгч байна.", "error");
        return false;
      }

      const purifier = await insertPurifier({
        name: nameInput.value.trim(),
        facility: facilityInput.value.trim(),
        location: locationInput.value.trim(),
        assigned_user_id: assignedInput.value
      });
      await refreshData();
      showToast(`${purifier.id} нэмэгдлээ: ${purifier.name}.`);
    }
  });
}

function openAssignPurifier(purifierId) {
  if (!requireRole(canAddPurifier(), roleMessage("засвар үйлчилгээний ажилтан болон админ"))) return;
  const purifier = getPurifier(purifierId);
  if (!purifier) return;
  const users = state.profiles.filter(profile => profile.role === "user");
  openDialog({
    title: "Цэвэршүүлэгчийн хариуцагч өөрчлөх",
    body: `<p><strong>${esc(purifier.name)}</strong> · ${esc(purifier.facility)} – ${esc(purifier.location)}</p>
      <div class="field"><label for="assigned-user-select">Хариуцах хэрэглэгч</label>
        <select id="assigned-user-select"><option value="">Хэрэглэгч сонгох…</option>${users.map(profile => `<option value="${esc(profile.id)}" ${profile.id === purifier.assigned_user_id ? "selected" : ""}>${esc(profile.full_name)} · ${esc(profile.email || "имэйлгүй")}</option>`).join("")}</select>
        <span class="field-error"></span></div>`,
    confirmText: "Хадгалах",
    async onConfirm() {
      const select = $("#assigned-user-select");
      if (!select.value) { setFieldError(select, "Хариуцах хэрэглэгчийг сонгоно уу."); return false; }
      await assignPurifier(purifierId, select.value);
      await refreshData();
      showToast(`${purifier.name} цэвэршүүлэгчийн хариуцагч шинэчлэгдлээ.`);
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
    body: row("ID", esc(p.id)) + row("Байгууллага", esc(p.facility)) + row("Байршил", esc(p.location)) +
          row("Төлөв", badge(p.status)) + row("Сүүлд солисон", formatDate(p.last_replacement_at)) +
          `<h3 class="detail-title">Засвар үйлчилгээний хүсэлтүүд</h3>` +
          (requests.map(r => row(`${esc(r.id)} · ${formatDateTime(r.reported_at)}`, badge(r.status))).join("")
            || `<p class="list-item-meta">Энэ цэвэршүүлэгчид хүсэлт одоогоор алга.</p>`)
  });
}

function openNotifications() {
  const needsAttention = state.requests.filter(r => r.status === "needs_replacement" || r.status === "rejected").length;
  const awaiting = state.requests.filter(r => r.status === "awaiting_verification").length;
  const body = needsAttention + awaiting === 0
    ? "<p>Бүх зүйл шийдэгдсэн. Хүлээгдэж буй хүсэлт алга.</p>"
    : `<p><strong>${needsAttention}</strong> цэвэршүүлэгчийн сав солих шаардлагатай.</p>
       <p><strong>${awaiting}</strong> солилт баталгаажуулалт хүлээж байна.</p>`;
  openDialog({ title: "Мэдэгдэл", body });
}

// Users page: asks for confirmation, then saves the new role
function handleRoleChange(event) {
  const select = event.target.closest(".role-select");
  if (!select) return;
  const profile = state.profiles.find(p => p.id === select.dataset.userId);
  const newRole = select.value;

  openDialog({
    title: "Эрх өөрчлөх",
    body: `<p>Хэрэглэгч: <strong>${esc(profile.full_name)}</strong></p>
           <p>Одоогийн эрх: ${ROLE_LABELS[profile.role]}</p>
           <p>Шинэ эрх: <strong>${ROLE_LABELS[newRole]}</strong></p>
           <p class="list-item-meta">Өөрчлөлт тухайн хэрэглэгчийн дэлгэц шинэчлэгдэх үед хүчинтэй болно.</p>`,
    confirmText: "Эрх өөрчлөх",
    async onConfirm() {
      await updateProfileRole(profile.id, newRole);
      await refreshData();
      showToast(`${profile.full_name} одоо «${ROLE_LABELS[newRole]}» боллоо.`);
    }
  });
}

/* ---------- 11. Events & start-up ---------- */
function handleActionClick(event) {
  const element = event.target.closest("[data-action]");
  if (!element) return;

  const id = element.dataset.id;
  const actions = {
    "view-purifier": () => openPurifierDetails(id),
    "assign-purifier": () => openAssignPurifier(id),
    "add-purifier":  openAddPurifier,
    "mark-replaced": () => openMarkReplaced(id),
    "approve":       () => openApprove(id),
    "reject":        () => openReject(id),
    "approve-location": () => reviewLocation(id, "approved"),
    "reject-location": () => reviewLocation(id, "rejected"),
    "notifications": openNotifications,
    "open-menu":     () => setSidebarOpen(true),
    "sign-out":      signOut,
    "reload":        () => window.location.reload()
  };
  if (actions[element.dataset.action]) actions[element.dataset.action]();
}

// Handles Цуцлах / Хаах and the confirm button. Confirm handlers may be async:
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

// Each page only has some of these elements; on() skips the ones that are missing
function bindEvents() {
  // Back button after signing out: the browser may show a saved copy of the old page.
  // Reloading makes the page check the login again.
  window.addEventListener("pageshow", event => {
    if (event.persisted && PAGE !== "login") window.location.reload();
  });

  // Login page
  on("#auth-form", "submit", handleAuthSubmit);
  on("#auth-switch-btn", "click", () => setAuthMode(authMode === "signin" ? "signup" : "signin"));
  on("#auth-forgot-btn", "click", () => setAuthMode("forgot"));

  // All app pages (menu, buttons and dialog use event delegation)
  document.addEventListener("click", handleActionClick);
  on("#app-dialog", "click", handleDialogClick);
  on("#sidebar-backdrop", "click", () => setSidebarOpen(false));

  // Purifiers page
  on("#purifier-search", "input", renderPurifiers);
  on("#purifier-status-filter", "change", renderPurifiers);
  on("#purifier-facility-filter", "change", renderPurifiers);

  // Location page
  on("#location-form", "submit", handleLocationSubmit);

  // Requests page
  on("#request-form", "submit", handleRequestSubmit);
  on("#request-purifier", "change", event => setFieldError(event.target, ""));
  on("#request-status-filter", "change", renderRequestList);

  // History page
  ["#history-from", "#history-to", "#history-facility", "#history-purifier", "#history-status"]
    .forEach(sel => on(sel, "change", renderHistory));
  on("#history-clear", "click", clearHistoryFilters);

  // Users page: closing the dialog redraws the table, which resets a dropdown whose change was cancelled
  on("#users-table-body", "change", handleRoleChange);
  on("#app-dialog", "close", () => { if (PAGE === "users" && currentUser()) renderUsers(); });
}

// Decides what to do with the current login state:
// login page + signed in  -> go to the dashboard
// app page + signed out   -> go to the login page
function routeBySession(session) {
  if (PAGE === "login") {
    if (!session) return;
    if (recoveryMode) return;      // the reset link signed us in: stay and show the new-password form
    if (passwordResetComplete) return; // wait for the user to sign in with the new password
    // An app page sent us here ("?noauth") because it saw no login, yet this page sees one.
    // That means the browser is not sharing the saved login between pages, and redirecting
    // again would loop forever. Explain instead.
    const sentHere = new URLSearchParams(window.location.search).has("noauth");
    if (sentHere && !loginAttempted) {
      setAuthMessage("Таны хөтөч нэвтрэлтийг хуудаснуудын хооронд хадгалахгүй байна. Файлыг давхар товшиж нээхийн оронд локал серверээр ажиллуулна уу: VS Code-ийн «Live Server» өргөтгөл, эсвэл хавтас дотроо терминалд «python -m http.server 8000» ажиллуулаад http://localhost:8000/login.html хаягаар орно уу.");
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next");
    // Only honor the local request-page redirect used by AquaTrack reminder emails.
    if (next && /^requests\.html\?purifier=[^&]+$/.test(next)) {
      goTo(next);
      return;
    }
    goTo("index.html");
    return;
  }
  if (session) startApp(session.user);
  else confirmSignedOut();
}

// An app page found no login. Double-check with getSession() (an early "no session" event can be
// wrong), then go to the login page. If we were just sent back from the login page (?noauth) and
// this page still loaded, the login page is not being served: stop instead of looping.
async function confirmSignedOut() {
  const { data } = await db.auth.getSession();
  if (data.session) { startApp(data.session.user); return; }

  if (new URLSearchParams(window.location.search).has("noauth")) {
    showStartError("Нэвтрэх хуудас (login.html) олдсонгүй эсвэл ачаалагдсангүй. login.html файл deploy хийгдсэн эсэхийг шалгана уу.");
    return;
  }
  goTo("login.html?noauth=1");
}

async function init() {
  document.body.insertAdjacentHTML("afterbegin", SPRITE);
  bindEvents();

  if (PAGE === "login") {
    setAuthMode("signin");

    // Opened from a password-reset email? (the address then contains "type=recovery")
    const hash = typeof initialUrlHash === "string" ? initialUrlHash : window.location.hash;
    if (hash.includes("type=recovery")) {
      recoveryMode = true;
      setAuthMode("recovery");
    } else if (hash.includes("error_code") || hash.includes("error=access_denied")) {
      setAuthMode("forgot");
      setAuthMessage("Холбоосын хугацаа дууссан эсвэл буруу байна. Шинэ холбоос авахын тулд имэйлээ дахин оруулна уу.");
    }
    try {
      // A message left by another page (e.g. "profile not found")
      const saved = sessionStorage.getItem("aquatrack_login_message");
      if (saved) { setAuthMessage(saved); sessionStorage.removeItem("aquatrack_login_message"); }
    } catch (e) { /* ignore */ }
  }

  // Stop early with a clear message if the keys have not been pasted in yet
  if (!supabaseConfigured) {
    if (PAGE !== "login") { goTo("login.html"); return; }
    $("#auth-setup-notice").hidden = false;
    $("#auth-submit").disabled = true;
    return;
  }

  // Runs on page load (saved session), sign in and sign out.
  // setTimeout avoids a known Supabase deadlock when calling the database inside this callback.
  db.auth.onAuthStateChange((event, session) => {
    setTimeout(() => {
      if (event === "PASSWORD_RECOVERY" && PAGE === "login") {
        recoveryMode = true;
        setAuthMode("recovery");
        return;
      }
      routeBySession(session);
    }, 0);
  });
  const { data } = await db.auth.getSession();   // backup in case the listener has not fired yet
  routeBySession(data.session);

  // Keep the screen fresh when other people make changes (app pages only)
  if (PAGE !== "login") {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && activeUserId) refreshData();
    });
    setInterval(() => {
      if (activeUserId && !document.hidden && !$("#app-dialog").open) refreshData();
    }, 30000);
  }
}

init();
