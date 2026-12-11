# Booking setup (Vercel + Upstash + Spacemail)

How it works:
- A customer picks an agent (if there's more than one), a service and a time. The time is locked the moment they confirm, so **nobody else can book it**.
- You get a **new booking alert** in your Spacemail inbox, and the customer gets a **confirmation**. Both come from your Spacemail address.
- You manage everything at **yoursite.com/admin.html**: upcoming bookings (with Cancel), each agent's weekly hours and days off, adding or removing agents, and the website colours.

## One-time setup in Vercel (works on a phone)

### 1. Add the booking database (free)
In the Vercel project: **Storage → Create Database → Upstash for Redis** (free plan) → connect it to this project. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you.

### 2. Add your settings
**Settings → Environment Variables**, tick Production:

| Name | Value |
|---|---|
| `SPACEMAIL_USER` | your full Spacemail address, e.g. `info@yourdomain.com` |
| `SPACEMAIL_PASS` | that mailbox's password |
| `ADMIN_PASSWORD` | a password you choose for /admin.html (at least 8 characters) |
| `ALERT_TO` | optional: a different address for alerts (default is `SPACEMAIL_USER`) |
| `OFFICE_PHONE` | optional: the office number printed in the customer's email |

### 3. Redeploy
**Deployments → latest → Redeploy.** Then tell Claude, who switches `CONFIG.booking` in `index.html` to `"email"`.

Passwords live only in Vercel, never in the code or on GitHub.

## Using the admin page
- **Bookings:** every upcoming booking with the customer's details. Cancel frees the time on the website (let the customer know yourself). The alert email also has a cancel link.
- **Agents and availability:** tick the days each agent works and set their hours; add days off for holidays. Turn off "Taking bookings" to hide an agent without deleting them. Press **Save changes**, and the website updates straight away.
- **Colours:** pick the scheme every visitor sees.

Services and their lengths are set in `index.html` (`SERVICES`) and `api/_rules.js`; keep the two the same.
