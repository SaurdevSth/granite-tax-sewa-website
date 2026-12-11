# Granite Tax Sewa website

- `index.html`: the public site with booking.
- `admin.html`: owner dashboard (bookings, agents and their hours, days off, colours). Protected by `ADMIN_PASSWORD`.
- `api/`: Vercel functions. `book` (locks the time in Upstash Redis, emails via Spacemail), `busy`, `settings`, `admin`, `cancel`.

`CONFIG.booking` in `index.html` is `demo` (saved in the visitor's browser, for previews) or `email` (the live setup). Setup steps: [SETUP.md](SETUP.md).
