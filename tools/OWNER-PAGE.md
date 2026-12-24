# Owner page: courses and webinars

Atish manages every course and webinar himself at **/admin.html** (not linked anywhere on the site,
hidden from Google). He signs in with a PIN that only he knows.

On that page he can add, edit, duplicate, hide or delete a course or webinar, and set for each one:
type, title, short description, what's included (the package), a picture (uploaded from the phone,
resized automatically), a YouTube video link, regular and offer prices, the offer end date and time
(India), what happens when the offer ends (regular price or close enrolment), and the two TagMango
payment links (offer price and regular price). Saved changes reach the website within a minute.

## First time
1. Open `/admin.html`. It asks for the one-time **setup code** (Anup has it) and a new PIN (6 to 10 digits).
2. After that, the setup code no longer works; sign in with the PIN.

## Safety
- The PIN is stored only as a salted hash. After 6 wrong tries from one network, sign-in locks for 15 minutes.
- A sign-in lasts 12 hours, or until "Sign out". The PIN can be changed from the page.
- **Forgot the PIN:** in the Cloudflare dashboard, Storage & Databases > KV > `regency-offers`, delete the key `pin`.
  The setup screen then appears again and the same setup code works once more.

## How it works
- Service: Cloudflare Worker `regency-offers` (source in `worker/offers-worker.js`) with the KV store `regency-offers`,
  at https://regency-offers.anupingole47.workers.dev. Free plan.
- The website reads `GET /offers` (config.js: `offersApi`). If the owner has added nothing yet, or the service
  can't be reached, the course written in `config.js` is shown instead.
- Videos are linked from YouTube (Unlisted is fine) rather than uploaded: YouTube streams smoothly on phones at no cost.
