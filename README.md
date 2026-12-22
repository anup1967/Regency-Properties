# Professional Realtors Hub · Regency Properties

Static website (plain HTML, no build step).

- `index.html` – main site
- `offer.html` – countdown payment page (links to TagMango checkout)
- `assets/logo.png` – logo (replace with the original file from the client)

## Edit the offer
Open `offer.html`, find the `CONFIG` block near the bottom, and set:
`course`, `mrp`, `price`, `offerEnds` (real deadline, IST) and `checkoutUrl` (TagMango link).

## Deploy on Cloudflare Pages
1. Push this folder to a GitHub repo.
2. Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick the repo.
3. Framework preset: **None**. Build command: *(leave empty)*. Build output directory: **/**
4. Deploy. Every push to `main` redeploys; other branches get preview URLs.
5. Later: Custom domains → add the client's domain.
