/* Regency Properties: courses and webinars service (Cloudflare Worker + KV)
   Public:  GET  /offers            the list the website shows
            GET  /img/<key>         an uploaded thumbnail
   Owner:   POST /setup  {code, pin}   one time: set the PIN (needs the setup code)
            POST /login  {pin}         returns a session token (12 hours)
            GET  /admin/offers         full list, including hidden rows
            PUT  /admin/offers         save the full list
            POST /admin/upload         thumbnail image bytes, returns its key
            POST /admin/pin  {pin, newPin}
            POST /logout
   PIN attempts are limited per network address; the PIN is stored only as a salted hash. */

const SETUP_HASH = "__SETUP_HASH__";       // sha-256 of the one-time setup code
const MAX_TRIES = 6, LOCK_SECS = 900, SESSION_SECS = 12 * 3600;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Access-Control-Max-Age": "86400",
};
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...cors, ...extra } });
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const rand = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const okPin = (p) => typeof p === "string" && /^\d{6,10}$/.test(p);

async function tooMany(env, ip) {
  const n = +(await env.KV.get("tries:" + ip)) || 0;
  return n >= MAX_TRIES;
}
async function failed(env, ip) {
  const n = (+(await env.KV.get("tries:" + ip)) || 0) + 1;
  await env.KV.put("tries:" + ip, String(n), { expirationTtl: LOCK_SECS });
}
async function session(env, req) {
  const t = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!/^[0-9a-f]{64}$/.test(t)) return null;
  return (await env.KV.get("sess:" + t)) ? t : null;
}

const s = (v, max = 300) => String(v == null ? "" : v).trim().slice(0, max);
const n = (v) => { const x = Number(String(v == null ? "" : v).replace(/[^\d.]/g, "")); return isFinite(x) ? Math.round(x) : 0; };
const url = (v) => { const u = s(v, 500); return /^https:\/\//i.test(u) ? u : ""; };
function clean(o, i) {
  const id = s(o.id || o.title || "offer-" + (i + 1), 60).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "offer-" + (i + 1);
  return {
    id, title: s(o.title, 120), type: /webinar/i.test(o.type) ? "Webinar" : "Course", details: s(o.details, 300),
    includes: (Array.isArray(o.includes) ? o.includes : String(o.includes || "").split("\n")).map((x) => s(x, 140)).filter(Boolean).slice(0, 20),
    video: url(o.video), thumb: /^img-[0-9a-f]{16}$/.test(o.thumb || "") ? o.thumb : "",
    mrp: n(o.mrp), price: n(o.price), ends: s(o.ends, 40),
    offerLink: url(o.offerLink), regularLink: url(o.regularLink),
    afterEnd: o.afterEnd === "close" ? "close" : "regular", show: o.show !== false,
  };
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url), p = u.pathname.replace(/\/+$/, "") || "/", m = req.method;
    const ip = req.headers.get("CF-Connecting-IP") || "0";
    if (m === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      /* ---------- public ---------- */
      if (m === "GET" && p === "/offers") {
        const list = JSON.parse((await env.KV.get("offers")) || "[]").filter((o) => o.show);
        return json({ offers: list, img: u.origin + "/img/" }, 200, { "Cache-Control": "public, max-age=30" });
      }
      if (m === "GET" && p.startsWith("/img/")) {
        const key = p.slice(5);
        if (!/^img-[0-9a-f]{16}$/.test(key)) return new Response("Not found", { status: 404, headers: cors });
        const { value, metadata } = await env.KV.getWithMetadata(key, { type: "arrayBuffer" });
        if (!value) return new Response("Not found", { status: 404, headers: cors });
        return new Response(value, { headers: { "Content-Type": (metadata && metadata.type) || "image/webp", "Cache-Control": "public, max-age=31536000, immutable", ...cors } });
      }

      /* ---------- sign-in ---------- */
      if (m === "GET" && p === "/status") return json({ pinSet: !!(await env.KV.get("pin")) });
      if (m === "POST" && p === "/setup") {
        if (await env.KV.get("pin")) return json({ error: "The PIN is already set." }, 409);
        if (await tooMany(env, ip)) return json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
        const b = await req.json();
        if ((await sha(s(b.code, 40).toUpperCase())) !== SETUP_HASH) { await failed(env, ip); return json({ error: "That setup code is not right." }, 403); }
        if (!okPin(b.pin)) return json({ error: "Choose a PIN of 6 to 10 digits." }, 400);
        const salt = rand(16);
        await env.KV.put("pin", JSON.stringify({ salt, h: await sha(salt + b.pin) }));
        return json({ ok: true });
      }
      if (m === "POST" && p === "/login") {
        if (await tooMany(env, ip)) return json({ error: "Too many attempts. Try again in 15 minutes." }, 429);
        const rec = JSON.parse((await env.KV.get("pin")) || "null");
        if (!rec) return json({ error: "setup" }, 409);
        const b = await req.json();
        if (!okPin(b.pin) || (await sha(rec.salt + b.pin)) !== rec.h) { await failed(env, ip); return json({ error: "Wrong PIN." }, 403); }
        await env.KV.delete("tries:" + ip);
        const t = rand(32);
        await env.KV.put("sess:" + t, "1", { expirationTtl: SESSION_SECS });
        return json({ token: t });
      }

      /* ---------- owner only ---------- */
      if (p.startsWith("/admin/") || p === "/logout") {
        const t = await session(env, req);
        if (!t) return json({ error: "Please sign in again." }, 401);
        if (m === "POST" && p === "/logout") { await env.KV.delete("sess:" + t); return json({ ok: true }); }
        if (m === "GET" && p === "/admin/offers") return json({ offers: JSON.parse((await env.KV.get("offers")) || "[]"), img: u.origin + "/img/" });
        if (m === "PUT" && p === "/admin/offers") {
          const b = await req.json();
          if (!Array.isArray(b.offers) || b.offers.length > 50) return json({ error: "Invalid list." }, 400);
          const list = b.offers.map(clean), seen = new Set();
          list.forEach((o) => { while (seen.has(o.id)) o.id += "-2"; seen.add(o.id); });
          await env.KV.put("offers", JSON.stringify(list));
          return json({ ok: true, offers: list });
        }
        if (m === "POST" && p === "/admin/upload") {
          const type = (req.headers.get("Content-Type") || "").split(";")[0];
          if (!/^image\/(webp|jpeg|png)$/.test(type)) return json({ error: "Upload a JPG, PNG or WebP image." }, 400);
          const buf = await req.arrayBuffer();
          if (buf.byteLength > 3 * 1024 * 1024) return json({ error: "Image is too large (max 3 MB)." }, 400);
          const key = "img-" + rand(8);
          await env.KV.put(key, buf, { metadata: { type } });
          return json({ key, url: u.origin + "/img/" + key });
        }
        if (m === "POST" && p === "/admin/pin") {
          const b = await req.json(), rec = JSON.parse((await env.KV.get("pin")) || "null");
          if (!rec || (await sha(rec.salt + s(b.pin))) !== rec.h) return json({ error: "Current PIN is wrong." }, 403);
          if (!okPin(b.newPin)) return json({ error: "Choose a PIN of 6 to 10 digits." }, 400);
          const salt = rand(16);
          await env.KV.put("pin", JSON.stringify({ salt, h: await sha(salt + b.newPin) }));
          return json({ ok: true });
        }
      }
      return json({ error: "Not found" }, 404);
    } catch (e) {
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  },
};
