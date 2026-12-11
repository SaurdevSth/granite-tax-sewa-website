// /api/cancel?ref=..&sig=..  The cancel link in the office's alert and the customer's confirmation.
// Cancelling here also emails the office so they know the time is free.
// GET shows the booking and a Cancel button; only the POST from that button cancels,
// so email link scanners can't cancel anything by opening the link.
const store = require("./_store");
const cancelBooking = require("./_cancel");
const mail = require("./_mail");

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:17px/1.55 system-ui,sans-serif;background:#f7f9f8;color:#1d2b2e;margin:0;padding:24px}main{max-width:480px;margin:8vh auto;background:#fff;border:1px solid #dbe5e1;border-radius:16px;padding:28px}
h1{font-size:24px;margin:0 0 12px}dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px}dt{color:#56676a}dd{margin:0;font-weight:600}
button{font:600 16px system-ui;min-height:48px;padding:12px 20px;border:0;border-radius:10px;background:#b23b3b;color:#fff;cursor:pointer;width:100%}</style></head><body><main>${body}</main></body></html>`;

module.exports = async (req, res) => {
  const q = req.query || {}, ref = String(q.ref || ""), sig = String(q.sig || "");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  if (!store.configured() || !/^GT-[A-Z0-9]{5}$/.test(ref) || !store.signOk(ref, sig)) return res.status(403).send(page("Link not valid", "<h1>This link isn't valid</h1><p>Use the cancel link from the booking alert email.</p>"));
  let b;
  try { b = await store.getBooking(ref); } catch (e) { return res.status(502).send(page("Try again", "<h1>Something went wrong</h1><p>Please try again in a minute.</p>")); }
  if (!b) return res.status(404).send(page("Not found", "<h1>Booking not found</h1>"));
  const details = `<dl><dt>Reference</dt><dd>${esc(b.ref)}</dd><dt>Customer</dt><dd>${esc(b.name)}</dd><dt>Service</dt><dd>${esc(b.service)}</dd><dt>When</dt><dd>${esc(b.when)}</dd></dl>`;
  if (b.status === "cancelled") return res.status(200).send(page("Already cancelled", `<h1>Already cancelled</h1>${details}<p>This time is open on the website again.</p>`));
  if (req.method === "POST") {
    try {
      await cancelBooking(b);
      try { await mail.transport().sendMail({ from: mail.from(), to: mail.alertTo(), replyTo: { name: b.name, address: b.email },
        subject: `Cancelled ${b.ref}: ${b.name}, ${b.when}`,
        text: `This booking was cancelled with its cancel link, and the time is open on the website again.\n\nReference: ${b.ref}\nService: ${b.service}\nWhen: ${b.when}\nClient: ${b.name}, ${b.phone}, ${b.email}` }); } catch (e) { console.error("cancel email failed", e && e.message); }
    } catch (e) { return res.status(502).send(page("Try again", "<h1>Couldn't cancel</h1><p>Please try again in a minute.</p>")); }
    return res.status(200).send(page("Cancelled", `<h1>Booking cancelled</h1>${details}<p>The time is open on the website again${b.gcal ? (b.gcalDeleteFailed ? ", but the calendar event couldn't be removed, so please delete it in Google Calendar" : " and the calendar event was removed") : ""}.</p>`));
  }
  return res.status(200).send(page("Cancel booking", `<h1>Cancel this booking?</h1>${details}<form method="post"><button type="submit">Cancel booking and free this time</button></form>`));
};
