# Booking emails through Spacemail

When someone books on the website, `api/book.js` sends two emails from your Spacemail address:

1. A **new booking alert** to you, with the customer's name, phone, email, service, time and notes. Hit Reply to answer the customer.
2. A **confirmation** to the customer with their reference number. If they reply, it comes to you.

It uses Spacemail's own mail server (`mail.spacemail.com`, port 465, SSL), so nothing goes through Google or any other service.

## One-time setup in Vercel (works on a phone)

1. Open the project in Vercel, then go to **Settings → Environment Variables**.
2. Add these, ticking Production (and Preview if you like):

| Name | Value |
|---|---|
| `SPACEMAIL_USER` | your full Spacemail address, e.g. `info@yourdomain.com` |
| `SPACEMAIL_PASS` | that mailbox's password |
| `ALERT_TO` | optional: a different address for alerts (default is `SPACEMAIL_USER`) |
| `OFFICE_PHONE` | optional: the office number printed in the customer's email |

3. Redeploy (Deployments → the latest one → Redeploy).
4. In `index.html`, `CONFIG.booking` must be `"email"` (Claude switches this for you).

The password lives only in Vercel. It is never in the code or on GitHub.

## Good to know

- Bookings are not stored in a database, so the site can't block two people choosing the same time. The alert email is your record; if a clash ever happens, reply to one customer with a new time.
- If emails don't arrive, check the Spacemail password, and check spam the first time.
