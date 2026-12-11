// GET /api/busy?agent=<id> -> times already booked for that agent, so the site can cross them out.
const store = require("./_store");
const gcal = require("./_gcal");
const { getSettings, upcomingDays } = require("./_rules");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!store.configured()) return res.status(500).json({ busy: [], error: "not_configured" });
  try {
    const agent = String((req.query && req.query.agent) || "");
    const ag = (await getSettings()).agents.find(a => a.id === agent);
    if (!ag) return res.status(400).json({ busy: [] });
    const [site, cal] = await Promise.all([
      store.busy(agent, upcomingDays()),
      gcal.busyBlocks(ag).catch(e => { console.error("freebusy failed", e && e.message); return []; })
    ]);
    return res.status(200).json({ busy: site.concat(cal) });
  } catch (e) {
    console.error("busy failed", e && e.message);
    return res.status(502).json({ busy: [], error: "store" });
  }
};
