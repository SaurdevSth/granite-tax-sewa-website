// POST /api/hold {agent, day, time, serviceId, token} -> holds that time for this visitor for a few
// 60 seconds (first come, first served) while they fill in their details, so nobody else can pick it. {release: true} lets it go.
const store = require("./_store");
const gcal = require("./_gcal");
const { SERVICES, getSettings, checkSlot, upcomingDays } = require("./_rules");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (!store.configured()) return res.status(500).json({ ok: false, error: "not_configured" });
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || typeof b !== "object") return res.status(400).json({ ok: false });
  const token = String(b.token || ""), day = String(b.day || "");
  if (!/^[a-z0-9]{8,40}$/i.test(token)) return res.status(400).json({ ok: false });
  try {
    const ag = (await getSettings()).agents.find(a => a.id === b.agent && a.active);
    if (!ag) return res.status(400).json({ ok: false });
    if (b.release) { if (/^\d{4}-\d{2}-\d{2}$/.test(day)) await store.unhold(ag.id, day, token); return res.status(200).json({ ok: true }); }
    const svc = SERVICES[b.serviceId], time = Number(b.time), len = svc ? svc.mins / 60 : 0;
    if (!svc || !isFinite(time) || checkSlot(ag, day, time, len)) return res.status(400).json({ ok: false, error: "invalid" });
    let cal;
    try { cal = await gcal.busyBlocks(ag, upcomingDays().length + 1, 0); }
    catch (e) { console.error("freebusy failed", e && e.message); return res.status(503).json({ ok: false, error: "calendar_check" }); }
    if (cal.some(x => x.day === day && x.time < time + len && time < x.time + x.len)) return res.status(409).json({ ok: false, taken: true });
    if (!(await store.hold(ag.id, day, time, len, token))) return res.status(409).json({ ok: false, taken: true });
    return res.status(200).json({ ok: true, seconds: store.HOLD_MS / 1000 });
  } catch (e) {
    console.error("hold failed", e && e.message);
    return res.status(502).json({ ok: false, error: "store" });
  }
};
