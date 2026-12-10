# Granite Tax Sewa website

Single-page site with appointment booking with Sachet Timalsina, EA. Everything lives in `index.html`; edit the `CONFIG` and `SERVICES` lists near the bottom of its script.

- **Colours:** three palettes (`spruce`, `himalaya`, `terracotta`). Set `CONFIG.palette`, and set `showPalettePicker: false` to hide the switcher once one is chosen. `?palette=himalaya` in the URL previews one.
- **Booking:** `CONFIG.booking` is `demo`, `sheet` (Google Sheet + emails) or `cal` (Cal.com). Setup steps are in [booking-backend/SETUP.md](booking-backend/SETUP.md).
