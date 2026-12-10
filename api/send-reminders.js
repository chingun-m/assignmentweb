const DAY_MS = 24 * 60 * 60 * 1000;
const REMINDER_INTERVAL_DAYS = 14;

function json(res, status, body) {
  res.status(status).setHeader("Content-Type", "application/json").send(JSON.stringify(body));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}

function isDue(dateValue, now) {
  const date = new Date(dateValue).getTime();
  return Number.isFinite(date) && now - date >= REMINDER_INTERVAL_DAYS * DAY_MS;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return json(res, 405, { error: "Method not allowed" });
  }

  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, REMINDER_FROM_EMAIL, APP_URL, CRON_SECRET } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !RESEND_API_KEY || !REMINDER_FROM_EMAIL || !APP_URL || !CRON_SECRET) {
    return json(res, 500, { error: "Reminder service environment variables are not configured." });
  }

  // Vercel Cron sends this header when CRON_SECRET is configured.
  const authorization = req.headers.authorization || "";
  if (authorization !== `Bearer ${CRON_SECRET}`) {
    return json(res, 401, { error: "Unauthorized" });
  }

  const supabaseBase = SUPABASE_URL.replace(/\/$/, "");
  const serviceHeaders = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json"
  };

  async function supabase(path, options = {}) {
    const response = await fetch(`${supabaseBase}/rest/v1/${path}`, {
      ...options,
      headers: { ...serviceHeaders, ...(options.headers || {}) }
    });
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!response.ok) throw new Error(`Supabase ${response.status}: ${typeof data === "string" ? data : JSON.stringify(data)}`);
    return data;
  }

  async function sendEmail({ to, purifier, dueDate }) {
    const requestPath = `requests.html?purifier=${encodeURIComponent(purifier.id)}`;
    const requestUrl = `${APP_URL.replace(/\/$/, "")}/login.html?next=${encodeURIComponent(requestPath)}`;
    const purifierName = escapeHtml(purifier.name || `#${purifier.id}`);
    const location = [purifier.facility, purifier.location].filter(Boolean).map(escapeHtml).join(" – ");
    const dateText = new Date(dueDate).toLocaleDateString("mn-MN", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Ulaanbaatar" });
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: REMINDER_FROM_EMAIL,
        to: [to],
        subject: "AquaTrack — шүүлтүүр солих захиалга өгөх сануулга",
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#172033;line-height:1.6"><h2>AquaTrack</h2><p>Сайн байна уу?</p><p><strong>${purifierName}</strong> цэвэршүүлэгчийн сүүлийн солилт баталгаажсанаас хойш 14 хоног өнгөрлөө. Шүүлтүүрээ шалгаж, шаардлагатай бол солих захиалга өгнө үү.</p>${location ? `<p style="color:#667085">${location}</p>` : ""}<p><a href="${escapeHtml(requestUrl)}" style="display:inline-block;background:#1769e0;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px">Захиалга өгөх</a></p><p style="font-size:13px;color:#667085">Сануулгын хугацаа: ${escapeHtml(dateText)}. Хэрэв та аль хэдийн захиалга өгсөн бол энэ имэйлийг үл тоомсорлож болно.</p><p>Баярлалаа,<br>AquaTrack баг</p></div>`
      })
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Resend ${response.status}: ${text}`);
  }

  try {
    const [purifiers, verifiedRequests, reminderRows] = await Promise.all([
      supabase("purifiers?select=id,name,facility,location,assigned_user_id&assigned_user_id=not.is.null"),
      supabase("replacement_requests?select=id,purifier_id,verified_at&status=eq.verified&verified_at=not.is.null&order=verified_at.desc"),
      supabase("replacement_reminders?select=purifier_id,last_verified_at,last_sent_at")
    ]);

    // The first row for each purifier is its most recently verified replacement.
    const latestByPurifier = new Map();
    for (const request of verifiedRequests) {
      if (!latestByPurifier.has(String(request.purifier_id))) latestByPurifier.set(String(request.purifier_id), request);
    }
    const purifierById = new Map(purifiers.map((purifier) => [String(purifier.id), purifier]));
    const remindersByPurifier = new Map(reminderRows.map((row) => [String(row.purifier_id), row]));
    const now = Date.now();
    const results = { sent: 0, notDue: 0, skippedNoVerifiedReplacement: 0, errors: [] };

    for (const purifier of purifiers) {
      const key = String(purifier.id);
      const latest = latestByPurifier.get(key);
      if (!latest || !purifier.assigned_user_id) {
        results.skippedNoVerifiedReplacement += 1;
        continue;
      }

      let reminder = remindersByPurifier.get(key);
      const verifiedAt = new Date(latest.verified_at).toISOString();
      if (!reminder || new Date(reminder.last_verified_at).getTime() !== new Date(verifiedAt).getTime()) {
        const reset = { purifier_id: purifier.id, last_verified_at: verifiedAt, last_sent_at: null };
        await supabase("replacement_reminders?on_conflict=purifier_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify(reset)
        });
        reminder = reset;
        remindersByPurifier.set(key, reminder);
      }

      const dueFrom = reminder.last_sent_at || reminder.last_verified_at;
      if (!isDue(dueFrom, now)) {
        results.notDue += 1;
        continue;
      }

      try {
        // Fetch the assigned user's email from Supabase Auth; never expose service credentials in the browser.
        const userResponse = await fetch(`${supabaseBase}/auth/v1/admin/users/${encodeURIComponent(purifier.assigned_user_id)}`, {
          headers: serviceHeaders
        });
        const userText = await userResponse.text();
        let userData;
        try { userData = userText ? JSON.parse(userText) : {}; } catch { userData = {}; }
        if (!userResponse.ok) throw new Error(`Could not load assigned user's email (${userResponse.status}): ${userText}`);
        const email = userData.email;
        if (!email) throw new Error("Assigned user has no email address in Supabase Auth.");

        await sendEmail({ to: email, purifier, dueDate: reminder.last_verified_at });
        const sentAt = new Date().toISOString();
        await supabase("replacement_reminders?on_conflict=purifier_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({ purifier_id: purifier.id, last_verified_at: verifiedAt, last_sent_at: sentAt })
        });
        reminder.last_sent_at = sentAt;
        results.sent += 1;
      } catch (error) {
        results.errors.push({ purifierId: purifier.id, message: error.message });
      }
    }

    return json(res, results.errors.length ? 207 : 200, results);
  } catch (error) {
    console.error("AquaTrack reminder job failed:", error);
    return json(res, 500, { error: "Reminder job failed. Check Vercel function logs." });
  }
};
