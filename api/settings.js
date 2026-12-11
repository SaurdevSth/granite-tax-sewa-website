// GET /api/settings -> what the public site needs: colours, and each active agent's hours and days off.
const store = require("./_store");
const { getSettings, DEFAULTS } = require("./_rules");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  let s = DEFAULTS;
  if (store.configured()) { try { s = await getSettings(); } catch (e) { console.error("settings failed", e && e.message); } }
  return res.status(200).json({
    palette: s.palette,
    uploadUrl: s.uploadUrl || "",
    uploadLabel: s.uploadLabel || "Upload documents",
    agents: s.agents.filter(a => a.active).map(({ id, name, role, hours, daysOff }) => ({ id, name, role, hours, daysOff }))
  });
};
