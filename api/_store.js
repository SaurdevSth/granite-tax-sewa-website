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

// Short holds: while someone fills in their details, the time they picked is held for them
// for a few minutes, so other visitors see it as taken straight away.
//   gts:hold:<agent>:<YYYY-MM-DD>  field = "HHMM"  value = "<visitor token>|<expires, ms>"
const holdKey = (agent, day) => `gts:hold:${agent}:${day}`;
const HOLD_MS = 60 * 1000; // 60 seconds, first come first served
// shared Lua: is block f held by someone other than token? (uses server time)
const HELD_BY_OTHER = `
local function nowms() local t = redis.call('TIME') return tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000) end
local function heldByOther(hk, f, token, now)
  local v = redis.call('HGET', hk, f)
  if not v then return false end
  local sep = string.find(v, '|', 1, true)
  local who, exp = string.sub(v, 1, sep - 1), tonumber(string.sub(v, sep + 1))
  if exp <= now then redis.call('HDEL', hk, f) return false end
  return who ~= token
end`;
// KEYS[1] busy hash, KEYS[2] hold hash; ARGV[1] ref, ARGV[2] token, ARGV[3..] blocks
const RESERVE = HELD_BY_OTHER + `
local now = nowms()
for i = 3, #ARGV do
  if redis.call('HEXISTS', KEYS[1], ARGV[i]) == 1 then return 0 end
  if heldByOther(KEYS[2], ARGV[i], ARGV[2], now) then return 0 end
end
for i = 3, #ARGV do redis.call('HSET', KEYS[1], ARGV[i], ARGV[1]) redis.call('HDEL', KEYS[2], ARGV[i]) end
redis.call('EXPIRE', KEYS[1], ${KEEP})
return 1`;
// KEYS[1] busy hash, KEYS[2] hold hash; ARGV[1] token, ARGV[2] expiry ms from now, ARGV[3..] blocks
// Drops this visitor's other holds on that day, then holds the new blocks if nobody has them.
const HOLD = HELD_BY_OTHER + `
local now = nowms()
for i = 3, #ARGV do
  if redis.call('HEXISTS', KEYS[1], ARGV[i]) == 1 then return 0 end
  if heldByOther(KEYS[2], ARGV[i], ARGV[1], now) then return 0 end
end
local all = redis.call('HGETALL', KEYS[2])
for i = 1, #all, 2 do if string.sub(all[i + 1], 1, #ARGV[1] + 1) == ARGV[1] .. '|' then redis.call('HDEL', KEYS[2], all[i]) end end
local exp = tostring(now + tonumber(ARGV[2]))
for i = 3, #ARGV do redis.call('HSET', KEYS[2], ARGV[i], ARGV[1] .. '|' .. exp) end
redis.call('PEXPIRE', KEYS[2], tonumber(ARGV[2]) + 60000)
return 1`;
// KEYS[1] hold hash; ARGV[1] token: drop all of this visitor's holds on that day
const UNHOLD = `
local all = redis.call('HGETALL', KEYS[1])
for i = 1, #all, 2 do if string.sub(all[i + 1], 1, #ARGV[1] + 1) == ARGV[1] .. '|' then redis.call('HDEL', KEYS[1], all[i]) end end
return 1`;
// KEYS = busy1, hold1, busy2, hold2, ...; ARGV[1] token. Read on the primary (EVAL), so it is never stale.
// Returns per day: { busy fields..., held-by-others fields... } as one list per day.
const READ = HELD_BY_OTHER + `
local now, out = nowms(), {}
for i = 1, #KEYS, 2 do
  local taken = redis.call('HKEYS', KEYS[i])
  local hf = redis.call('HKEYS', KEYS[i + 1])
  for _, f in ipairs(hf) do if heldByOther(KEYS[i + 1], f, ARGV[1], now) then table.insert(taken, f) end end
  table.insert(out, taken)
end
return out`;
const RELEASE = `
for i = 2, #ARGV do if redis.call('HGET', KEYS[1], ARGV[i]) == ARGV[1] then redis.call('HDEL', KEYS[1], ARGV[i]) end end
return 1`;

const tok = t => /^[a-z0-9]{8,40}$/i.test(String(t || "")) ? String(t) : "-";
async function reserve(agent, day, time, len, ref, token) {
  return (await cmd("EVAL", RESERVE, "2", dayKey(agent, day), holdKey(agent, day), ref, tok(token), ...blocks(time, len))) === 1;
}
async function hold(agent, day, time, len, token) {
  if (tok(token) === "-") return false;
  return (await cmd("EVAL", HOLD, "2", dayKey(agent, day), holdKey(agent, day), token, String(HOLD_MS), ...blocks(time, len))) === 1;
}
async function unhold(agent, day, token) {
  if (tok(token) === "-") return;
  await cmd("EVAL", UNHOLD, "1", holdKey(agent, day), token);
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
async function busy(agent, days, token) {
  const keys = [];
  days.forEach(d => keys.push(dayKey(agent, d), holdKey(agent, d)));
  const res = await cmd("EVAL", READ, String(keys.length), ...keys, tok(token));
  const out = [];
  res.forEach((fields, i) => (fields || []).forEach(f => out.push({ day: days[i], time: Number(f.slice(0, 2)) + (f.slice(2) === "30" ? 0.5 : 0), len: 0.5 })));
  return out;
}

// signature for the owner's cancel link
const sign = ref => crypto.createHmac("sha256", "gts-cancel:" + TOKEN()).update(ref).digest("hex").slice(0, 32);
const signOk = (ref, sig) => { const a = Buffer.from(sign(ref)), b = Buffer.from(String(sig || "")); return a.length === b.length && crypto.timingSafeEqual(a, b); };

// Times blocked by the office from /admin.html (lunch, meetings, days off). Each block claims the
// same 30-minute fields a booking does, so the website stops offering those times instantly.
async function saveBlock(k) {
  await pipeline([["SET", "gts:block:" + k.id, JSON.stringify(k), "EX", String(KEEP)],
                  ["ZADD", "gts:blocks", String(Date.parse(k.day + "T00:00:00Z") / 1000 + k.from * 3600), k.id]]);
}
async function listBlocks(limit = 300) {
  const ids = await cmd("ZRANGEBYSCORE", "gts:blocks", String(Math.floor(Date.now() / 1000) - 86400), "+inf", "LIMIT", "0", String(limit));
  if (!ids || !ids.length) return [];
  return (await cmd("MGET", ...ids.map(i => "gts:block:" + i))).filter(Boolean).map(v => JSON.parse(v));
}
async function getBlock(id) { const v = await cmd("GET", "gts:block:" + id); return v ? JSON.parse(v) : null; }
async function deleteBlock(id) { await pipeline([["DEL", "gts:block:" + id], ["ZREM", "gts:blocks", id]]); }

module.exports = { saveBlock, listBlocks, getBlock, deleteBlock, cmd, listBookings, configured, reserve, release, hold, unhold, HOLD_MS, saveBooking, getBooking, deleteBooking, busy, sign, signOk, blocks };
