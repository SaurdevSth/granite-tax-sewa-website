// Vercel serverless function: receives a booking from the website and emails it
// through Spaceship Spacemail SMTP. Settings come from Vercel environment variables:
//   SPACEMAIL_USER  your full Spacemail address (bookings are sent from it)
//   SPACEMAIL_PASS  that mailbox's password (set it in Vercel only, never in code)
//   ALERT_TO        where new-booking alerts go (optional, defaults to SPACEMAIL_USER)
//   OFFICE_PHONE    shown in the customer's confirmation (optional)
const nodemailer = require("nodemailer");

const BUSINESS = "Granite Tax Sewa";
const AGENT = "Sachet Timalsina, EA";

const clean = (v, max = 300) => String(v == null ? "" : v).replace(/[\r\n]+/g, " ").trim().slice(0, max);
const cleanBlock = (v, max = 1500) => String(v == null ? "" : v).trim().slice(0, max);

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "method" });
  const { SPACEMAIL_USER, SPACEMAIL_PASS, ALERT_TO, OFFICE_PHONE } = process.env;
  if (!SPACEMAIL_USER || !SPACEMAIL_PASS) return res.status(500).json({ ok: false, error: "not_configured" });

  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || typeof b !== "object") return res.status(400).json({ ok: false, error: "invalid" });
  if (b.website) return res.status(200).json({ ok: true, ref: "GT-OK" }); // honeypot: bots fill hidden fields

  const name = clean(b.name, 120), email = clean(b.email, 200), phone = clean(b.phone, 40);
  const service = clean(b.service, 80), when = clean(b.dayLabel, 60) + " at " + clean(b.timeLabel, 20);
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.replace(/\D/g, "").length < 7 ||
      !service || !/^\d{4}-\d{2}-\d{2}$/.test(String(b.day || ""))) {
    return res.status(400).json({ ok: false, error: "invalid" });
  }
  const video = !!b.video, note = cleanBlock(b.note);
  const ref = "GT-" + Math.random().toString(36).slice(2, 7).toUpperCase();

  const mail = nodemailer.createTransport({
    host: "mail.spacemail.com", port: 465, secure: true,
    auth: { user: SPACEMAIL_USER, pass: SPACEMAIL_PASS }
  });
  const from = { name: BUSINESS, address: SPACEMAIL_USER };

  try {
    await mail.sendMail({
      from, to: ALERT_TO || SPACEMAIL_USER, replyTo: { name, address: email },
      subject: `New booking ${ref}: ${name}, ${when}`,
      text: [`New appointment booked on the website.`, ``,
        `Reference: ${ref}`, `Service: ${service}`, `When: ${when}`, `Meeting: ${video ? "Video call" : "In person"}`, ``,
        `Name: ${name}`, `Phone: ${phone}`, `Email: ${email}`, `Notes: ${note || "-"}`, ``,
        `Reply to this email to reach the customer.`].join("\n")
    });
    await mail.sendMail({
      from, to: { name, address: email }, replyTo: ALERT_TO || SPACEMAIL_USER,
      subject: `Your appointment with ${AGENT} (${ref})`,
      text: [`Hi ${name},`, ``,
        `Thank you for booking with ${BUSINESS}. Here are your details:`, ``,
        `Service: ${service}`, `When: ${when}`, `With: ${AGENT}`,
        `Meeting: ${video ? "Video call (we'll email you the link before the day)" : "In person at our office"}`,
        `Reference: ${ref}`, ``,
        `Please bring your photo ID, W-2s and 1099s, and last year's tax return if you have them.`, ``,
        `Need to change or cancel? Just reply to this email${OFFICE_PHONE ? " or call " + OFFICE_PHONE : ""}.`, ``,
        `See you soon,`, AGENT, BUSINESS].join("\n")
    });
    return res.status(200).json({ ok: true, ref });
  } catch (e) {
    console.error("booking email failed", e && e.message);
    return res.status(502).json({ ok: false, error: "send_failed" });
  }
};
