// Booking storage on Upstash Redis (added through Vercel → Storage → Upstash).
// Uses the REST API, so no extra packages. Each agent has one hash per day:
//   gts:busy:<agent>:<YYYY-MM-DD>  field = "HHMM" (30-minute block)  value = booking reference
// A Lua script checks and claims every block of a booking in one step, so two
// people can never get the same time, even if they press Confirm together.
const crypto = require("crypto");

const URL_ = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const configured = () => !!(URL_() && TOKEN());

async function call(path, body) {
  const r = await fetch(URL_() + path, { method: "POST", headers: { Authorization: "Bearer " + TOKEN() }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error("redis: " + (j.error || r.status));
  return j;
}
const cmd = async (...args) => (await call("", args)).result;
const pipeline = async cmds => (await call("/pipeline", cmds)).map(x => { if (x.error) throw new Error("redis: " + x.error); return x.result; });

const dayKey = (agent, day) => `gts:busy:${agent}:${day}`;
const KEEP = 60 * 60 * 24 * 400; // keep records about 13 months

// time is hours (9.5 = 9:30), len is hours; returns the 30-minute blocks it covers
function blocks(time, len) {
  const out = [];
  for (let h = Math.round(time * 2); h < Math.round((time + len) * 2); h++) {
    out.push(String(Math.floor(h / 2)).padStart(2, "0") + (h % 2 ? "30" : "00"));
  }
  return out;
}

const RESERVE = `
for i = 2, #ARGV do if redis.call('HEXISTS', KEYS[1], ARGV[i]) == 1 then return 0 end end
for i = 2, #ARGV do redis.call('HSET', KEYS[1], ARGV[i], ARGV[1]) end
redis.call('EXPIRE', KEYS[1], ${KEEP})
return 1`;
const RELEASE = `
for i = 2, #ARGV do if redis.call('HGET', KEYS[1], ARGV[i]) == ARGV[1] then redis.call('HDEL', KEYS[1], ARGV[i]) end end
return 1`;

async function reserve(agent, day, time, len, ref) {
  return (await cmd("EVAL", RESERVE, "1", dayKey(agent, day), ref, ...blocks(time, len))) === 1;
}
async function release(agent, day, time, len, ref) {
  await cmd("EVAL", RELEASE, "1", dayKey(agent, day), ref, ...blocks(time, len));
}
async function saveBooking(b) {
  await pipeline([["SET", "gts:booking:" + b.ref, JSON.stringify(b), "EX", String(KEEP)],
                  ["ZADD", "gts:bookings", String(Date.parse(b.day + "T00:00:00Z") / 1000 + b.time * 3600), b.ref]]);
}
// bookings from yesterday onward, soonest first
async function listBookings(limit = 300) {
  const refs = await cmd("ZRANGEBYSCORE", "gts:bookings", String(Math.floor(Date.now() / 1000) - 86400), "+inf", "LIMIT", "0", String(limit));
  if (!refs || !refs.length) return [];
  return (await cmd("MGET", ...refs.map(r => "gts:booking:" + r))).filter(Boolean).map(v => JSON.parse(v));
}
async function getBooking(ref) { const v = await cmd("GET", "gts:booking:" + ref); return v ? JSON.parse(v) : null; }
async function deleteBooking(ref) { await pipeline([["DEL", "gts:booking:" + ref], ["ZREM", "gts:bookings", ref]]); }

// taken 30-minute blocks for the given days -> [{day, time, len: 0.5}]
async function busy(agent, days) {
  const res = await pipeline(days.map(d => ["HKEYS", dayKey(agent, d)]));
  const out = [];
  res.forEach((fields, i) => (fields || []).forEach(f => out.push({ day: days[i], time: Number(f.slice(0, 2)) + (f.slice(2) === "30" ? 0.5 : 0), len: 0.5 })));
  return out;
}

// signature for the owner's cancel link
const sign = ref => crypto.createHmac("sha256", "gts-cancel:" + TOKEN()).update(ref).digest("hex").slice(0, 32);
const signOk = (ref, sig) => { const a = Buffer.from(sign(ref)), b = Buffer.from(String(sig || "")); return a.length === b.length && crypto.timingSafeEqual(a, b); };

module.exports = { cmd, listBookings, configured, reserve, release, saveBooking, getBooking, deleteBooking, busy, sign, signOk, blocks };
