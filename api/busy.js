// GET /api/busy?agent=<id> -> times already booked for that agent, so the site can cross them out.
const store = require("./_store");
const { getSettings, upcomingDays } = require("./_rules");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!store.configured()) return res.status(500).json({ busy: [], error: "not_configured" });
  try {
    const agent = String((req.query && req.query.agent) || "");
    if (!(await getSettings()).agents.some(a => a.id === agent)) return res.status(400).json({ busy: [] });
    return res.status(200).json({ busy: await store.busy(agent, upcomingDays()) });
  } catch (e) {
    console.error("busy failed", e && e.message);
    return res.status(502).json({ busy: [], error: "store" });
  }
};
