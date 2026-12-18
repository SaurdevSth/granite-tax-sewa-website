// POST /api/book: claims the time (so nobody else can book it), saves the booking,
// then emails the office and the customer through Spacemail. See SETUP.md.
const store = require("./_store");
const mail = require("./_mail");
const gcal = require("./_gcal");
const { SERVICES, getSettings, checkSlot, upcomingDays } = require("./_rules");

const clean = (v, max = 300) => String(v == null ? "" : v).replace(/[\r\n]+/g, " ").trim().slice(0, max);
const fmtTime = t => { const H = Math.floor(t), M = Math.round((t - H) * 60); return ((H + 11) % 12 + 1) + ":" + String(M).padStart(2, "0") + " " + (H < 12 ? "AM" : "PM"); };
const h = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDay = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "method" });
  if (!mail.configured() || !store.configured()) return res.status(500).json({ ok: false, error: "not_configured" });

  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || typeof b !== "object") return res.status(400).json({ ok: false, error: "invalid" });
  if (b.website) return res.status(200).json({ ok: true, ref: "GT-OK" }); // spam trap

  let settings;
  try { settings = await getSettings(); } catch (e) { return res.status(502).json({ ok: false, error: "store" }); }
  const ag = settings.agents.find(a => a.id === b.agent && a.active);
  const agent = ag ? ag.id : "";
  const svc = SERVICES[b.serviceId];
  const name = clean(b.name, 120), email = clean(b.email, 200), phone = clean(b.phone, 40), note = String(b.note || "").trim().slice(0, 1500);
  const day = String(b.day || ""), time = Number(b.time), len = svc ? svc.mins / 60 : 0;
  if (!svc || name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.replace(/\D/g, "").length < 7 || !isFinite(time) || checkSlot(ag, day, time, len)) {
    return res.status(400).json({ ok: false, error: "invalid" });
  }

  const ref = "GT-" + Math.random().toString(36).slice(2, 7).toUpperCase();
  const when = fmtDay(day) + " at " + fmtTime(time);
  const rec = { ref, agent, serviceId: b.serviceId, service: svc.name, day, time, len, when, name, email, phone, note, video: !!b.video, created: new Date().toISOString(), status: "booked" };

  // Already busy in the agent's Google Calendar (events added by hand too)? Fresh check, no cache.
  // Fail-safe: if the calendar can't be checked right now, don't take the booking.
  let cal;
  try { cal = await gcal.busyBlocks(ag, upcomingDays().length + 1, 0); }
  catch (e) { console.error("freebusy check failed", e && e.message); return res.status(503).json({ ok: false, error: "calendar_check" }); }
  if (cal.some(x => x.day === day && x.time < time + len && time < x.time + x.len)) return res.status(409).json({ ok: false, taken: true });
  try {
    if (!(await store.reserve(agent, day, time, len, ref, b.token))) return res.status(409).json({ ok: false, taken: true });
    await store.saveBooking(rec);
  } catch (e) {
    console.error("store failed", e && e.message);
    return res.status(502).json({ ok: false, error: "store" });
  }

  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const cancelUrl = `https://${host}/api/cancel?ref=${ref}&sig=${store.sign(ref)}`;
  const t = mail.transport(), from = mail.from(), office = mail.alertTo(), phoneLine = process.env.OFFICE_PHONE;
  try {
    await t.sendMail({
      from, to: office, replyTo: { name, address: email },
      subject: `New booking ${ref}: ${name}, ${when}`,
      text: [`New appointment booked on the website.`, ``,
        `Reference: ${ref}`, `With: ${ag.name}`, `Service: ${svc.name} (${svc.mins} min)`, `When: ${when}`, `Meeting: ${rec.video ? "Video call" : "In person"}`, ``,
        `Name: ${name}`, `Phone: ${phone}`, `Email: ${email}`, `Notes: ${note || "-"}`, ``,
        `Reply to this email to reach the customer.`, ``,
        `To cancel this booking and free the time on the website:`, cancelUrl].join("\n")
    });
  } catch (e) {
    console.error("alert email failed", e && e.message);
    try { await store.release(agent, day, time, len, ref); await store.deleteBooking(ref); } catch (_) {}
    return res.status(502).json({ ok: false, error: "send_failed" });
  }
  let calendarIssue = "";
  try { // put it straight into the agent's Google Calendar (if set up); never blocks the booking
    const ev = await gcal.createEvent(rec, ag, process.env.OFFICE_ADDRESS || "1100 Hooksett Rd, Suite 102-3, Hooksett, NH 03106");
    if (ev) { rec.gcal = ev; await store.saveBooking(rec); } else calendarIssue = gcal.issue();
  } catch (e) { console.error("calendar insert failed", e && e.message); calendarIssue = String(e && e.message || "error").slice(0, 200); }
  const up = settings.uploadUrl ? { url: settings.uploadUrl, label: settings.uploadLabel || "Upload documents" } : null;
  const meeting = rec.video ? "Video call (we'll email you the link before the day)" : "In person at our office";
  const lines = [`Hi ${name},`, ``, `Thank you for booking with ${mail.BUSINESS}. Here are your details:`, ``,
    `Service: ${svc.name}`, `When: ${when}`, `With: ${ag.name}`, `Meeting: ${meeting}`, `Reference: ${ref}`, ``];
  if (up) lines.push(`${up.label}: please upload your tax documents through our secure client portal, not by email:`, up.url, ``);
  lines.push(`Please bring your photo ID, W-2s and 1099s, and last year's tax return if you have them.`, ``,
    `Need to change it? Just reply to this email${phoneLine ? " or call " + phoneLine : ""}.`, `To cancel: ${cancelUrl}`, ``,
    `See you soon,`, ag.name, mail.BUSINESS);
  const row = (k, v) => `<tr><td style="padding:4px 16px 4px 0;color:#56676a">${h(k)}</td><td style="padding:4px 0">${h(v)}</td></tr>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1d2b2e;max-width:560px">
<p>Hi ${h(name)},</p><p>Thank you for booking with ${h(mail.BUSINESS)}. Here are your details:</p>
<table style="border-collapse:collapse;margin:0 0 16px">${row("Service", svc.name)}${row("When", when)}${row("With", ag.name)}${row("Meeting", meeting)}${row("Reference", ref)}</table>
${up ? `<p style="margin:20px 0 6px"><a href="${h(up.url)}" target="_blank" rel="noopener" style="display:inline-block;background:#2c5f5d;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px">${h(up.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;color:#56676a">Please upload your tax documents through our secure client portal, not by email.</p>` : ""}
<p>Please bring your photo ID, W-2s and 1099s, and last year's tax return if you have them.</p>
<p>Need to change it? Just reply to this email${phoneLine ? " or call " + h(phoneLine) : ""}. To cancel, <a href="${h(cancelUrl)}">use this link</a>.</p>
<p>See you soon,<br>${h(ag.name)}<br>${h(mail.BUSINESS)}</p></div>`;
  try {
    await t.sendMail({
      from, to: { name, address: email }, replyTo: office,
      subject: `Your appointment with ${ag.name} (${ref})`,
      text: lines.join("\n"), html
    });
  } catch (e) {
    console.error("customer email failed", e && e.message); // booking stands; the office already has the alert
  }
  return res.status(200).json({ ok: true, ref, calendar: !!rec.gcal, cancelUrl });
};
