// POST /api/admin  (used by /admin.html). Needs the ADMIN_PASSWORD set in Vercel,
// sent as "Authorization: Bearer <password>". Actions: load, save, cancel, block, unblock, calcheck.
const crypto = require("crypto");
const store = require("./_store");
const { getSettings, saveSettings, upcomingDays } = require("./_rules");
const cancelBooking = require("./_cancel");
const gcal = require("./_gcal");

function passOk(given) {
  const want = process.env.ADMIN_PASSWORD || "";
  if (want.length < 8) return false;
  const a = crypto.createHash("sha256").update(String(given)).digest(), b = crypto.createHash("sha256").update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (!store.configured()) return res.status(500).json({ ok: false, error: "Storage isn't connected yet (see SETUP.md)." });
  if (!process.env.ADMIN_PASSWORD) return res.status(500).json({ ok: false, error: "ADMIN_PASSWORD isn't set in Vercel yet." });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  const failKey = "gts:adminfail:" + ip;
  try {
    const fails = Number(await store.cmd("GET", failKey)) || 0;
    if (fails >= 10) return res.status(429).json({ ok: false, error: "Too many wrong passwords. Try again in 15 minutes." });
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!passOk(token)) {
      await store.cmd("INCR", failKey); await store.cmd("EXPIRE", failKey, "900");
      return res.status(401).json({ ok: false, error: "Wrong password." });
    }

    let b = req.body; if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } } b = b || {};
    if (b.action === "save") {
      const settings = await saveSettings(b.settings);
      return res.status(200).json({ ok: true, settings });
    }
    if (b.action === "cancel") {
      const bk = await store.getBooking(String(b.ref || ""));
      if (!bk) return res.status(404).json({ ok: false, error: "Booking not found." });
      await cancelBooking(bk);
      return res.status(200).json({ ok: true, booking: bk });
    }
    if (b.action === "block") { // block time on the website straight away, and add a Busy event to the calendar
      const settings = await getSettings();
      const ag = settings.agents.find(a => a.id === b.agent) || settings.agents[0];
      const day = String(b.day || ""), allDay = !!b.allDay;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !upcomingDays().includes(day)) throw new Error("Pick a date between today and the end of the booking window.");
      const from = allDay ? 5 : Number(b.from), to = allDay ? 22 : Number(b.to);
      const half = t => isFinite(t) && Math.round(t * 2) === t * 2 && t >= 5 && t <= 22;
      if (!half(from) || !half(to) || to <= from) throw new Error("Pick a start time before the end time.");
      const id = "BLK-" + Math.random().toString(36).slice(2, 8).toUpperCase();
      const note = String(b.note || "").replace(/[\r\n]+/g, " ").trim().slice(0, 80);
      if (!(await store.reserve(ag.id, day, from, to - from, id, "-"))) throw new Error("Part of that time is already booked, or a customer is booking it right now. Check Bookings, or pick other times.");
      const k = { id, agent: ag.id, day, from, to, allDay, note, created: new Date().toISOString() };
      try { const ev = await gcal.createBlockEvent(k, ag); if (ev) k.gcal = ev; } catch (e) { console.error("block event failed", e && e.message); k.gcalFailed = true; }
      await store.saveBlock(k);
      return res.status(200).json({ ok: true, block: k });
    }
    if (b.action === "unblock") {
      const k = await store.getBlock(String(b.id || ""));
      if (!k) return res.status(404).json({ ok: false, error: "That block was already removed." });
      await store.release(k.agent, k.day, k.from, k.to - k.from, k.id);
      try { await gcal.deleteEvent(k); } catch (e) { console.error("block event delete failed", e && e.message); }
      await store.deleteBlock(k.id);
      return res.status(200).json({ ok: true });
    }
    if (b.action === "calcheck") { // what the website sees in Google Calendar over the next 30 days
      const settings = await getSettings();
      const ag = settings.agents.find(a => a.id === b.agent) || settings.agents[0];
      if (!gcal.configured()) return res.status(200).json({ ok: true, check: { connected: false, issue: gcal.issue(), events: [] } });
      try { const r = await gcal.listEvents(ag, 30); return res.status(200).json({ ok: true, check: { connected: true, ...r } }); }
      catch (e) { return res.status(200).json({ ok: true, check: { connected: true, error: String(e.message || e).slice(0, 200), events: [] } }); }
    }
    return res.status(200).json({ ok: true, settings: await getSettings(), bookings: await store.listBookings(), blocks: await store.listBlocks(), calendar: { connected: gcal.configured(), issue: gcal.issue(), defaultCalendar: process.env.GOOGLE_CALENDAR_ID || "" } });
  } catch (e) {
    console.error("admin failed", e && e.message);
    return res.status(e.message && e.message.startsWith("redis") ? 502 : 400).json({ ok: false, error: e.message.startsWith("redis") ? "Storage error, please try again." : e.message });
  }
};
