# Granite Tax Sewa website

Single-page site with appointment booking with Sachet Timalsina, EA. The page is `index.html`; edit the `CONFIG` and `SERVICES` lists near the bottom of its script.

- **Colours:** three palettes (`spruce`, `himalaya`, `terracotta`). Set `CONFIG.palette`, and set `showPalettePicker: false` to hide the switcher once one is chosen. `?palette=himalaya` in the URL previews one.
- **Booking:** `CONFIG.booking` is `demo` (saved in the visitor's browser), `email` (sent to your Spacemail inbox by `api/book.js`) or `cal` (Cal.com). Email setup is in [SETUP.md](SETUP.md).
