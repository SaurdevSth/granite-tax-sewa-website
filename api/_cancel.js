// Shared by the email cancel link and /admin.html: frees the time and removes the calendar event.
const store = require("./_store");
const gcal = require("./_gcal");
module.exports = async function cancelBooking(b) {
  if (b.status === "cancelled") return b;
  await store.release(b.agent, b.day, b.time, b.len, b.ref);
  b.status = "cancelled"; b.cancelled = new Date().toISOString();
  try { await gcal.deleteEvent(b); if (b.gcal) b.gcal.deleted = true; }
  catch (e) { console.error("calendar delete failed", e && e.message); b.gcalDeleteFailed = true; }
  await store.saveBooking(b);
  return b;
};
