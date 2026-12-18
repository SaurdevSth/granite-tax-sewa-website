// Settings the owner edits in /admin (agents, weekly hours, days off, colours),
// stored in Upstash Redis. Services stay fixed here and in index.html.
const store = require("./_store");

const SERVICES = {
  return: { name: "Year-end tax return", mins: 60 },
  business: { name: "Self-employed and business", mins: 90 },
  consult: { name: "Tax consultation", mins: 30 },
  irs: { name: "IRS notice help", mins: 60 }
};
const PALETTES = ["spruce", "himalaya", "terracotta"];
const DAYS_AHEAD = 62;
const STD = { 0: null, 1: [9, 17], 2: [9, 17], 3: [9, 17], 4: [9, 17], 5: [9, 17], 6: [10, 14] };
const DEFAULTS = {
  palette: "spruce",
  agents: [{ id: "sachet", name: "Sachet Timilsina, EA", role: "IRS Enrolled Agent", active: true, hours: STD, daysOff: [] }]
};

const isHalf = n => typeof n === "number" && isFinite(n) && n * 2 === Math.round(n * 2);
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);

// clean whatever the admin page sends; throws on nonsense
function sanitize(input) {
  const palette = PALETTES.includes(input && input.palette) ? input.palette : "spruce";
  const list = Array.isArray(input && input.agents) ? input.agents.slice(0, 12) : [];
  const seen = new Set(), agents = [];
  for (const a of list) {
    const name = String(a.name || "").trim().slice(0, 60);
    if (!name) continue;
    let id = slug(a.id || name) || "agent";
    while (seen.has(id)) id += "-2";
    seen.add(id);
    const hours = {};
    for (let d = 0; d < 7; d++) {
      const h = a.hours && a.hours[d];
      hours[d] = Array.isArray(h) && isHalf(h[0]) && isHalf(h[1]) && h[0] >= 5 && h[1] <= 22 && h[1] - h[0] >= 0.5 ? [h[0], h[1]] : null;
    }
    const daysOff = (Array.isArray(a.daysOff) ? a.daysOff : []).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).slice(0, 200);
    const cal = String(a.calendarId || "").trim().slice(0, 200);
    const calendarId = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cal) ? cal : "";
    agents.push({ id, name, role: String(a.role || "").trim().slice(0, 80), active: a.active !== false, hours, daysOff, calendarId });
  }
  if (!agents.length) throw new Error("Add at least one agent");
  let uploadUrl = String((input && input.uploadUrl) || "").trim().slice(0, 500);
  try { const u = new URL(uploadUrl); if (u.protocol !== "https:") uploadUrl = ""; } catch { uploadUrl = ""; }
  let uploadLabel = String((input && input.uploadLabel) || "").trim().slice(0, 40) || "Upload documents";
  if (uploadLabel === "Upload a file") uploadLabel = "Upload documents"; // earlier text, replaced by the new default (Dec 2026)
  return { palette, agents, uploadUrl, uploadLabel };
}

async function getSettings() {
  try { const v = await store.cmd("GET", "gts:settings"); return v ? sanitize(JSON.parse(v)) : DEFAULTS; }
  catch (e) { if (e.message.startsWith("redis")) throw e; return DEFAULTS; }
}
async function saveSettings(s) { const clean = sanitize(s); await store.cmd("SET", "gts:settings", JSON.stringify(clean)); return clean; }

const ymd = d => d.toISOString().slice(0, 10);
// Bookings open through April 30 of the coming tax season (this year's until April 30 has passed),
// and always at least DAYS_AHEAD days ahead.
function bookUntil(now = new Date()) {
  let y = now.getUTCFullYear();
  if (now > new Date(Date.UTC(y, 3, 30, 23, 59))) y++;
  const apr = new Date(Date.UTC(y, 3, 30)), min = new Date(now.getTime() + DAYS_AHEAD * 864e5);
  return ymd(apr > min ? apr : min);
}
function upcomingDays() { const out = [], t = new Date(), end = bookUntil(); t.setUTCHours(0, 0, 0, 0); t.setUTCDate(t.getUTCDate() - 1); while (ymd(t) <= end && out.length < 400) { out.push(ymd(t)); t.setUTCDate(t.getUTCDate() + 1); } return out; }

// null if the agent works then, else a reason
function checkSlot(agent, day, time, len) {
  if (!agent || !agent.active) return "agent";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !upcomingDays().includes(day)) return "day";
  if (agent.daysOff.includes(day)) return "off";
  const h = agent.hours[new Date(day + "T12:00:00Z").getUTCDay()];
  if (!h) return "closed";
  if (!isHalf(time) || time < h[0] || time + len > h[1]) return "hours";
  return null;
}
module.exports = { SERVICES, PALETTES, DEFAULTS, sanitize, getSettings, saveSettings, upcomingDays, bookUntil, checkSlot };
