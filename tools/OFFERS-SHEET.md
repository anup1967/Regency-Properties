# (Older option) Courses and webinars from a Google Sheet

The owner page (tools/OWNER-PAGE.md) replaces this. Kept only as an alternative.


The website reads every course and webinar (title, prices, offer end time and TagMango links)
from a Google Sheet that Atish edits himself. No code changes are needed after the first setup.

## One-time setup (Anup)
1. Upload `tools/Offers sheet template.xlsx` to the owner's Google Drive and open it with Google Sheets
   (File > Save as Google Sheets).
2. File > Share > Publish to web > choose the "Offers" sheet and "Comma-separated values (.csv)" > Publish.
3. Copy the link and paste it into `config.js` as `offersSheet: "…"`, then push.
4. Share the sheet (edit access) with the owner only.

## Owner: day to day
- One row per course or webinar. Change the end time, prices or links and the site follows
  (Google refreshes the published copy within about 5 minutes).
- Two TagMango links per row: one at the offer price, one at the regular price. When the timer ends
  the site switches to the regular link by itself, so the price shown always matches the price charged.
  "After the offer ends: close" stops enrolment instead.
- Set "Show on website" to No to hide a row.
- Page for a row: `pay.html?offer=<ID>`. With two or more rows, the home page lists them all with their own timers.

If the sheet can't be reached, the site falls back to the offers written in `config.js`.
