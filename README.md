# Regency Properties website

Static site: plain HTML, CSS and JavaScript, no build step. Deployed by GitHub Pages from `main`.

| File | Purpose |
|---|---|
| `index.html` | Main site: real estate services, about, videos, course, community, FAQ, contact |
| `pay.html` | Course countdown payment page (links to TagMango checkout) |
| `offer.html` | Redirect to `pay.html` so old links keep working |
| `config.js` | **Edit this for offers and contact details**: course name, prices, deadline, TagMango link, WhatsApp, phones, email, address, YouTube, videos |
| `styles.css` | All styles (royal light theme) |
| `app.js` | All behaviour: countdown with server time, mobile menu, YouTube click-to-load, scroll animations |
| `assets/` | Logo (SVG), favicon, founder photo, share image |

## Changing the offer
Open `config.js` and edit `mrp`, `price`, `offerEnds` (ISO date with +05:30) and `checkoutUrl`. Both pages update.

## Countdown
Counts to the fixed `offerEnds` date and corrects for a wrong device clock using the server's time, so refreshing, switching browsers or changing the clock cannot reset it. Nothing is stored in the browser.

## Adding a video
Add `["VIDEO_ID", "Title"]` to `videos` in `config.js`.

## Background map
`assets/ulwe-map.svg` is generated from OpenStreetMap data (`tools/osm-export.geojson`, © OpenStreetMap contributors, ODbL) by `python3 tools/build-map.py` (needs shapely and networkx).
