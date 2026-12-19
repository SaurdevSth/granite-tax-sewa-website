// Google Calendar sync through a service account (no extra packages).
// Vercel environment variables:
//   GOOGLE_SERVICE_ACCOUNT_KEY  the service account's JSON key file contents (or the same, base64-encoded)
//   GOOGLE_CALENDAR_ID          the calendar to write to, e.g. granitetaxsewa@gmail.com
//                               (an agent can have their own calendar in /admin.html)
//   OFFICE_TZ                   optional, defaults to America/New_York
// The calendar must be shared with the service account's email with "Make changes to events".
const crypto = require("crypto");

const TZ = () => process.env.OFFICE_TZ || "America/New_York";
let cached = null; // { token, exp }

function key() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
  if (!raw) return null;
  try {
    const txt = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const k = JSON.parse(txt);
    return k.client_email && k.private_key ? k : null;
  } catch { return null; }
}
const configured = () => !!key();
const b64u = b => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

async function token() {
  if (cached && cached.exp > Date.now() + 60000) return cached.token;
  const k = key(), now = Math.floor(Date.now() / 1000);
  const unsigned = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64u(JSON.stringify({
    iss: k.client_email, scope: "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600
  }));
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(k.private_key);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: unsigned + "." + b64u(sig) })
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error("gcal token: " + (j.error_description || j.error || r.status));
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}

const pad = n => String(n).padStart(2, "0");
function local(day, hours) { // "2027-01-09", 13.5 -> "2027-01-09T13:30:00"
  const H = Math.floor(hours), M = Math.round((hours - H) * 60);
  return `${day}T${pad(H)}:${pad(M)}:00`;
}
const calFor = agent => (agent && agent.calendarId) || process.env.GOOGLE_CALENDAR_ID || "";

// returns { calendarId, eventId } or null when calendar sync isn't set up
async function createEvent(b, agent, office) {
  const cal = calFor(agent);
  if (!configured() || !cal) return null;
  const body = {
    summary: `${b.service}: ${b.name}`,
    location: b.video ? "Video call" : (office || ""),
    description: [
      `Booked on the website. Reference ${b.ref}`, ``,
      `With: ${agent ? agent.name : ""}`, `Service: ${b.service}`, `Meeting: ${b.video ? "Video call" : "In person"}`, ``,
      `Client: ${b.name}`, `Phone: ${b.phone}`, `Email: ${b.email}`, `Notes: ${b.note || "-"}`
    ].join("\n"),
    start: { dateTime: local(b.day, b.time), timeZone: TZ() },
    end: { dateTime: local(b.day, b.time + b.len), timeZone: TZ() },
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 30 }, { method: "email", minutes: 1440 }] },
    extendedProperties: { private: { gtsRef: b.ref } }
  };
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events`, {
    method: "POST", headers: { Authorization: "Bearer " + (await token()), "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("gcal insert: " + r.status + " " + ((j.error && j.error.message) || ""));
  return { calendarId: cal, eventId: j.id };
}

// a Busy event for time the office blocked in /admin.html
async function createBlockEvent(k, agent) {
  const cal = calFor(agent);
  if (!configured() || !cal) return null;
  const next = d => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  const body = {
    summary: "Blocked" + (k.note ? ": " + k.note : ""),
    description: `Blocked from the website admin (${k.id}). Removing the block in admin removes this event.`,
    transparency: "opaque",
    start: k.allDay ? { date: k.day } : { dateTime: local(k.day, k.from), timeZone: TZ() },
    end: k.allDay ? { date: next(k.day) } : { dateTime: local(k.day, k.to), timeZone: TZ() },
    reminders: { useDefault: false },
    extendedProperties: { private: { gtsBlock: k.id } }
  };
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events`, {
    method: "POST", headers: { Authorization: "Bearer " + (await token()), "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("gcal insert: " + r.status + " " + ((j.error && j.error.message) || ""));
  fbCache.delete(cal);
  return { calendarId: cal, eventId: j.id };
}

// what is in the calendar over the next days, with whether each entry blocks the website (admin check)
async function listEvents(agent, days = 30) {
  const cal = calFor(agent);
  if (!configured() || !cal) return { calendarId: cal, events: [] };
  const q = new URLSearchParams({ timeMin: new Date(Date.now() - 36e5).toISOString(), timeMax: new Date(Date.now() + days * 864e5).toISOString(),
    singleEvents: "true", orderBy: "startTime", maxResults: "250" });
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal)}/events?${q}`, { headers: { Authorization: "Bearer " + (await token()) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("gcal list: " + r.status + " " + ((j.error && j.error.message) || ""));
  const events = (j.items || []).filter(e => e.status !== "cancelled").map(e => {
    const allDay = !!(e.start && e.start.date), p = e.extendedProperties && e.extendedProperties.private || {};
    const s = allDay ? null : localParts(Date.parse(e.start.dateTime)), en = allDay ? null : localParts(Date.parse(e.end.dateTime));
    return { title: String(e.summary || "(no title)").slice(0, 120), allDay, day: allDay ? e.start.date : s.day, from: s ? s.time : null, to: en ? (en.day === s.day ? en.time : 24) : null,
      free: e.transparency === "transparent", source: p.gtsRef ? "booking" : p.gtsBlock ? "block" : "manual" };
  });
  return { calendarId: cal, events };
}

async function deleteEvent(b) {
  if (!configured() || !b || !b.gcal || !b.gcal.eventId) return;
  const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(b.gcal.calendarId)}/events/${encodeURIComponent(b.gcal.eventId)}`, {
    method: "DELETE", headers: { Authorization: "Bearer " + (await token()) }
  });
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error("gcal delete: " + r.status);
  fbCache.delete(b.gcal.calendarId);
}

// Busy times in the calendar (events marked Busy, including ones added by hand),
// as office-local 30-minute blocks: [{day:"2027-01-16", time:13.5, len:0.5}]
const fbCache = new Map(); // calendarId -> { at, blocks }
function localParts(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: Number(p.hour) + Number(p.minute) / 60 };
}
async function busyBlocks(agent, days = 63, maxAgeMs = 10000) {
  const cal = calFor(agent);
  if (!configured() || !cal) return [];
  const hit = fbCache.get(cal);
  if (hit && hit.days >= days && Date.now() - hit.at < maxAgeMs) return hit.blocks;
  // Google answers at most about two months per freeBusy request, so ask in 56-day pieces, all at once
  const auth = "Bearer " + (await token()), start = Date.now() - 864e5, end = Date.now() + days * 864e5, CHUNK = 56 * 864e5, parts = [];
  for (let t = start; t < end; t += CHUNK) parts.push([t, Math.min(t + CHUNK, end)]);
  let answers;
  try { answers = await Promise.all(parts.map(async ([a, b]) => {
    const r = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
      method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ timeMin: new Date(a).toISOString(), timeMax: new Date(b).toISOString(), items: [{ id: cal }] })
    });
    const j = await r.json().catch(() => ({}));
    const c = j.calendars && j.calendars[cal];
    if (!r.ok || !c || (c.errors && c.errors.length)) throw new Error("gcal freebusy: " + r.status + " " + JSON.stringify((c && c.errors) || j.error || ""));
    return c.busy || [];
  })); } catch (e) { if (hit) e.stale = hit.blocks; throw e; } // callers can still show the last known busy times
  const c = { busy: [].concat(...answers) };
  const seen = new Set(), blocks = [], STEP = 18e5;
  for (const b of c.busy || []) {
    const s = Date.parse(b.start), e = Date.parse(b.end);
    for (let t = Math.floor(s / STEP) * STEP; t < e && blocks.length < 5000; t += STEP) {
      const l = localParts(t), k = l.day + "|" + l.time;
      if (!seen.has(k)) { seen.add(k); blocks.push({ day: l.day, time: Math.floor(l.time * 2) / 2, len: 0.5 }); }
    }
  }
  fbCache.set(cal, { at: Date.now(), days, blocks });
  return blocks;
}

// why calendar sync is off, for the admin page and booking response (no secrets)
function issue() {
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_KEY) return "GOOGLE_SERVICE_ACCOUNT_KEY is not set";
  if (!key()) return "GOOGLE_SERVICE_ACCOUNT_KEY could not be read (paste the whole JSON file)";
  if (!process.env.GOOGLE_CALENDAR_ID) return "GOOGLE_CALENDAR_ID is not set";
  return "";
}
module.exports = { configured, createEvent, createBlockEvent, listEvents, deleteEvent, issue, busyBlocks, _localParts: localParts, _local: local };
