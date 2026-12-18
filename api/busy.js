// GET /api/busy?agent=<id>&token=<visitor> -> times that can't be booked for that agent:
// booked on the site, held by another visitor who is filling in the form, or busy in the
// agent's Google Calendar (including events added by hand). Read fresh on every call.
const store = require("./_store");
const gcal = require("./_gcal");
const { getSettings, upcomingDays } = require("./_rules");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!store.configured()) return res.status(500).json({ busy: [], error: "not_configured" });
  try {
    const q = req.query || {}, agent = String(q.agent || "");
    const ag = (await getSettings()).agents.find(a => a.id === agent);
    if (!ag) return res.status(400).json({ busy: [] });
    const days = upcomingDays();
    let calendarOk = true;
    const [site, cal] = await Promise.all([
      store.busy(agent, days, q.token),
      gcal.busyBlocks(ag, days.length + 1, 5000).catch(e => { console.error("freebusy failed", e && e.message); calendarOk = false; return e.stale || []; })
    ]);
    return res.status(200).json({ busy: site.concat(cal), until: days[days.length - 1], calendarOk, at: Date.now() });
  } catch (e) {
    console.error("busy failed", e && e.message);
    return res.status(502).json({ busy: [], error: "store" });
  }
};
