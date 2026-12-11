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

## Google Calendar (bookings go straight into Sachet's calendar)

Each booking becomes an event in `granitetaxsewa@gmail.com`'s calendar, with the client's details and reminders 30 minutes (pop-up) and 1 day (email) before. Cancelling from the email link or /admin.html removes the event. If the calendar is ever disconnected, bookings and emails still work; events just stop appearing.

Do steps 1 to 4 signed in as **granitetaxsewa@gmail.com**. A computer is easiest.

1. **Create a project and turn on the Calendar API.** Open https://console.cloud.google.com/projectcreate, name it `granite-tax-sewa`, click Create. Then open https://console.cloud.google.com/apis/library/calendar-json.googleapis.com, check the new project is selected at the top, and click **Enable**.
2. **Create the service account.** Open https://console.cloud.google.com/iam-admin/serviceaccounts, click **Create service account**, name it `website-bookings`, click **Done** (skip the optional steps). Copy its email; it looks like `website-bookings@granite-tax-sewa.iam.gserviceaccount.com`.
3. **Download its key.** Click the service account → **Keys** → **Add key** → **Create new key** → **JSON** → Create. A `.json` file downloads. Keep it private and don't send it to anyone, including in chat.
4. **Share the calendar with it.** Open https://calendar.google.com/calendar/u/0/r/settings, click the calendar under "Settings for my calendars" → **Share with specific people or groups** → **Add people**, paste the service account email, choose **Make changes to events**, Send.
5. **Add it to Vercel.** Project → Settings → Environment Variables:
   - `GOOGLE_SERVICE_ACCOUNT_KEY`: open the downloaded `.json` file in a text editor and paste **all** of it as the value.
   - `GOOGLE_CALENDAR_ID`: `granitetaxsewa@gmail.com`
6. **Redeploy** (Deployments → latest → Redeploy).

/admin.html → Agents and availability shows "Google Calendar connected" once it works. Each agent can also have their own calendar there (share it with the same service account email).
