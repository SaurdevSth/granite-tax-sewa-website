// POST /api/admin  (used by /admin.html). Needs the ADMIN_PASSWORD set in Vercel,
// sent as "Authorization: Bearer <password>". Actions: load, save, cancel.
const crypto = require("crypto");
const store = require("./_store");
const { getSettings, saveSettings } = require("./_rules");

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
      if (bk.status !== "cancelled") {
        await store.release(bk.agent, bk.day, bk.time, bk.len, bk.ref);
        bk.status = "cancelled"; bk.cancelled = new Date().toISOString();
        await store.saveBooking(bk);
      }
      return res.status(200).json({ ok: true, booking: bk });
    }
    return res.status(200).json({ ok: true, settings: await getSettings(), bookings: await store.listBookings() });
  } catch (e) {
    console.error("admin failed", e && e.message);
    return res.status(e.message && e.message.startsWith("redis") ? 502 : 400).json({ ok: false, error: e.message.startsWith("redis") ? "Storage error, please try again." : e.message });
  }
};
