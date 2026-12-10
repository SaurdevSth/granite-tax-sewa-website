/**
 * Granite Tax Sewa booking backend (Google Apps Script).
 * Saves each booking to this Google Sheet, blocks double booking,
 * and emails both Sachet and the customer. See SETUP.md.
 */
const OWNER_EMAIL = "sachet@example.com";   // where new booking alerts go
const BUSINESS = "Granite Tax Sewa";
const OFFICE_PHONE = "(000) 000-0000";
const SHEET_NAME = "Bookings";
const HEAD = ["Reference","Booked at","Date","Time","Service","Minutes","Name","Phone","Email","Video call","Notes","Status","day","time","len"];

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) { sh = ss.insertSheet(SHEET_NAME); sh.appendRow(HEAD); sh.setFrozenRows(1); sh.hideColumns(13, 3); }
  return sh;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function active_() {
  const rows = sheet_().getDataRange().getValues().slice(1);
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  const d = v => v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd") : String(v);
  return rows.filter(r => String(r[11]) !== "Cancelled" && d(r[12]) >= today)
             .map(r => ({ day: d(r[12]), time: Number(r[13]), len: Number(r[14]) }));
}

/** GET ?action=busy -> times already taken (no names or contact details). */
function doGet(e) {
  if (e && e.parameter && e.parameter.action === "busy") return json_({ busy: active_() });
  return json_({ ok: true });
}

/** POST booking JSON from the website. */
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const b = JSON.parse(e.postData.contents);
    const day = String(b.day || ""), time = Number(b.time), len = Number(b.len);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isFinite(time) || !(len > 0) || !b.name || !b.email) return json_({ ok: false, error: "invalid" });
    const clash = active_().some(x => x.day === day && time < x.time + x.len && x.time < time + len);
    if (clash) return json_({ ok: false, taken: true });
    const ref = "GT-" + Utilities.getUuid().slice(0, 5).toUpperCase();
    const clean = v => String(v == null ? "" : v).slice(0, 500).replace(/^[=+\-@]/, "'$&");
    sheet_().appendRow([ref, new Date(), clean(b.dayLabel || day), clean(b.timeLabel), clean(b.service), Math.round(len * 60),
      clean(b.name), clean(b.phone), clean(b.email), b.video ? "Yes" : "No", clean(b.note), "Booked", day, time, len]);

    const when = (b.dayLabel || day) + " at " + (b.timeLabel || "");
    MailApp.sendEmail({
      to: OWNER_EMAIL, replyTo: String(b.email),
      subject: "New booking " + ref + ": " + b.name + ", " + when,
      body: "Service: " + b.service + "\nWhen: " + when + "\nName: " + b.name + "\nPhone: " + b.phone +
            "\nEmail: " + b.email + "\nVideo call: " + (b.video ? "Yes" : "No") + "\nNotes: " + (b.note || "-") + "\n\nReference " + ref
    });
    MailApp.sendEmail({
      to: String(b.email), replyTo: OWNER_EMAIL, name: BUSINESS,
      subject: "Your appointment with Sachet Timalsina, EA (" + ref + ")",
      body: "Hi " + b.name + ",\n\nYou're booked for " + b.service + " on " + when + (b.video ? ", by video call. We'll email you the link before the day." : ".") +
            "\n\nReference: " + ref + "\n\nNeed to change or cancel? Reply to this email or call " + OFFICE_PHONE +
            ".\n\nSee you soon,\nSachet Timalsina, EA\n" + BUSINESS
    });
    return json_({ ok: true, ref: ref });
  } catch (err) {
    return json_({ ok: false, error: "server" });
  } finally {
    lock.releaseLock();
  }
}
