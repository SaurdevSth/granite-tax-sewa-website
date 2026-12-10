# Booking setup

The site's booking form works in three modes. Set `booking` in the `CONFIG` block near the bottom of `index.html`.

| Mode | What happens | Set |
|---|---|---|
| `demo` | Bookings stay in the visitor's browser. Preview only. | nothing |
| `sheet` | Bookings go to a Google Sheet, double booking is blocked, and Sachet and the customer both get an email. | `sheetUrl` |
| `cal` | Sachet's Cal.com calendar replaces the form (calendar sync, reminders, reschedule links). | `calLink` |

## Google Sheet (about 10 minutes, on a computer)

1. Create a new Google Sheet in the account that should own the bookings, for example "Granite Tax Sewa bookings".
2. In the sheet, open **Extensions → Apps Script**. Delete what is there and paste in `Code.gs` from this folder.
3. At the top of the script, change `OWNER_EMAIL` to Sachet's email and `OFFICE_PHONE` to the office number. Save.
4. Click **Deploy → New deployment**. Type: **Web app**. Execute as: **Me**. Who has access: **Anyone**. Click Deploy and allow the permissions.
5. Copy the web app URL (it ends in `/exec`).
6. In `index.html` set `booking: "sheet"` and `sheetUrl: "<that URL>"`.

Bookings then appear in the **Bookings** tab. To cancel one, type `Cancelled` in its Status cell and the time opens up again. Opening hours are in `CONFIG.hours` in `index.html`.

## Cal.com (on a phone or computer)

1. Sign up free at cal.com as Sachet and connect Sachet's Google or Outlook calendar.
2. Create event types to match the services (60-minute tax return, 90-minute business, 30-minute consultation, 60-minute IRS notice help) and set working hours.
3. In `index.html` set `booking: "cal"` and `calLink: "<cal.com username>"`.
