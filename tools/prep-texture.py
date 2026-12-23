"""Paint a colour texture for the 3D map and place buildings and trees.

Reads assets/map3d.json (built by prep-3d.py from the OpenStreetMap export) and writes:
  assets/map-texture.jpg   land and sea colours, in map space (u = x, v = z)
  assets/map3d.json        adds "tex", "bldg" and "trees"

Everything is derived from the OSM shapes: sea depth tint from distance to the shore,
mudflats and mangrove along the coast, built-up tint along the main roads.
Buildings and trees are stylised and scattered procedurally inside those zones.
Run:  python3 tools/prep-texture.py
"""
import json, math
import numpy as np, cv2

rng = np.random.default_rng(7)
J = "assets/map3d.json"
d = json.load(open(J))
(minx, minz), (maxx, maxz) = d["bounds"]
W, D = maxx - minx, maxz - minz
N = 3072
S = N / max(W, D)                       # pixels per unit (1 unit = 10 m)
TW, TH = int(round(W * S)), int(round(D * S))

def px(pts):
    return np.array([[(x - minx) * S, (z - minz) * S] for x, z in pts], np.float32)

def fill(polys, img, val):
    for rings in polys:
        cv2.fillPoly(img, [np.round(px(rings[0]) * 16).astype(np.int32)], val, cv2.LINE_AA, 4)
        for h in rings[1:]:
            cv2.fillPoly(img, [np.round(px(h) * 16).astype(np.int32)], 0, cv2.LINE_AA, 4)

def lines(ls, img, width_units, val=255):
    for l in ls:
        if len(l) > 1:
            cv2.polylines(img, [np.round(px(l) * 16).astype(np.int32)], False, val,
                          max(1, int(round(width_units * S))), cv2.LINE_AA, 4)

land = np.zeros((TH, TW), np.uint8); fill(d["land"], land, 255)
lake = np.zeros((TH, TW), np.uint8); fill(d["water"], lake, 255)
landm = (land > 127) & ~(lake > 127)
seam = ~landm

def noise(scale, octaves=4):
    out = np.zeros((TH, TW), np.float32); amp = 1; tot = 0
    for o in range(octaves):
        s = max(2, int(max(TW, TH) / (scale / 2 ** o)))
        r = rng.random((s, s)).astype(np.float32)
        out += cv2.resize(r, (TW, TH), interpolation=cv2.INTER_CUBIC) * amp
        tot += amp; amp *= .5
    return out / tot

# distances in units
dsea = cv2.distanceTransform((land > 127).astype(np.uint8), cv2.DIST_L2, 5) / S   # inside land: distance to the sea (lakes ignored)
dland = cv2.distanceTransform(seam.astype(np.uint8), cv2.DIST_L2, 5) / S   # inside sea: distance to land

# built-up density along the roads
roads = np.zeros((TH, TW), np.uint8)
for k, w in (("trunk", 3), ("primary", 3), ("secondary", 2.5)):
    lines(d["roads"].get(k, []), roads, w)
town = np.zeros((TH, TW), np.uint8)
for k, w in (("primary", 3), ("secondary", 3)):
    lines(d["roads"].get(k, []), town, w)
# street density over ~1.2 km: dense street grids read as towns, lone highways do not
dens = cv2.GaussianBlur(town.astype(np.float32) / 255, (0, 0), 120 * S)
dens = dens / np.percentile(dens[landm], 97)
urban = np.clip((dens - .28) / .5, 0, 1)
# OSM place points (towns and cities) also mark built-up centres
seed = np.zeros((TH, TW), np.float32)
for l in d["labels"]:
    r = {"city": 190, "town": 120, "home": 150}.get(l["k"])
    if r:
        cx, cy = (l["p"][0] - minx) * S, (l["p"][1] - minz) * S
        cv2.circle(seed, (int(cx), int(cy)), int(r * S), 1.0, -1, cv2.LINE_AA)
seed = cv2.GaussianBlur(seed, (0, 0), 50 * S)
urban = np.clip(np.maximum(urban, seed * .95) * landm, 0, 1)
runway = np.zeros((TH, TW), np.uint8); lines(d["runway"], runway, 60)
airportw = np.clip(cv2.GaussianBlur(runway.astype(np.float32) / 255, (0, 0), 45 * S) * 6, 0, 1)
airport = airportw > .3

n1, n2, n3 = noise(400), noise(140), noise(40, 3)

def C(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
def mix(a, b, t): return a * (1 - t[..., None]) + b * t[..., None]
def ss(e0, e1, x): t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

# ---- sea: shallow and silty near the shore, deeper offshore ----
shallow, mid, deep = C("#9FC3BE"), C("#7FA9BA"), C("#5F8DA6")
sea = mix(shallow + 0 * n1[..., None], mid, ss(8, 90, dland))
sea = mix(sea, deep, ss(90, 420, dland))
sea = mix(sea, sea * .93, n1 * .6)
mud = C("#C8BD9A")                                       # intertidal mudflats
sea = mix(sea, mud, ss(30, 0, dland) * (.35 + .5 * n2) * (dland < 30))
lakes = lake > 127
sea[lakes] = mix(sea, C("#8DB4BC"), np.ones_like(n1))[lakes]

# ---- land ----
grass, scrub, forest = C("#D4D3A6"), C("#BFC38E"), C("#93A970")
city, city2, mangrove = C("#ECE3D0"), C("#E0D6C2"), C("#6E8E57")
g = mix(grass, scrub, ss(.35, .7, n1))
g = mix(g, C("#DCCB9E"), ss(.42, .2, n2) * .8)          # dry fields
g = mix(g, forest, ss(.62, .82, n2 * .6 + n1 * .4))
mang = ss(70, 8, dsea) * ss(.3, .55, n2) * (1 - urban * .8)
g = mix(g, mangrove, np.clip(mang, 0, 1))
u = ss(.2, .8, urban + (n3 - .5) * .35 + (n2 - .5) * .2)
g = mix(g, mix(city, city2, n3), u)
g = mix(g, C("#DAD2C2"), airportw * (.75 + .25 * n3))
g = mix(g, g * .94, n3 * .5)                              # fine grain
beach = ss(4, 0, dsea) * (1 - mang)
g = mix(g, C("#E6D9B6"), beach * .7)

img = np.where(landm[..., None], g, sea)
# soft shading along the coast for a little depth
edge = ss(3, 0, dland) * seam
img = mix(img, img * .85, edge)
img = np.clip(img, 0, 255).astype(np.uint8)

# ---- buildings: in built-up zones, off roads, away from the shore and airport ----
road_near = cv2.dilate(roads, np.ones((3, 3), np.uint8)) > 0
bl = []
tries = 0
while len(bl) < 2600 and tries < 400000:
    tries += 1
    x, y = rng.random() * (TW - 1), rng.random() * (TH - 1)
    i, j = int(y), int(x)
    if not landm[i, j] or airport[i, j] or road_near[i, j] or dsea[i, j] < 12: continue
    if rng.random() > u[i, j] ** 1.8: continue
    wx, wz = x / S + minx, y / S + minz
    if math.hypot(wx, wz) < 30: continue                 # keep the office pin clear
    tall = rng.random() < .18 * urban[i, j]
    h = rng.uniform(9, 16) if tall else rng.uniform(2.2, 6.5)
    bl.append([round(wx, 1), round(wz, 1), round(rng.uniform(4, 9), 1), round(rng.uniform(4, 9), 1), round(h, 1), round(rng.uniform(0, 3.14), 2)])

# ---- trees: mangroves along the coast, groves in green areas ----
tr = []
tries = 0
while len(tr) < 3200 and tries < 400000:
    tries += 1
    x, y = rng.random() * (TW - 1), rng.random() * (TH - 1)
    i, j = int(y), int(x)
    if not landm[i, j] or airport[i, j] or road_near[i, j]: continue
    p = max(mang[i, j] * .9, ss(.62, .85, n2[i, j] * .6 + n1[i, j] * .4) * (1 - urban[i, j]) * .7)
    if rng.random() > p: continue
    tr.append([round(x / S + minx, 1), round(y / S + minz, 1), round(rng.uniform(2.5, 5.5), 1), 1 if mang[i, j] > .4 else 0])

# ---- contact shadows under buildings and trees, baked into the ground ----
ao = np.zeros((TH, TW), np.float32)
for x, z, bw, bd, h, r in bl:
    c = ((x - minx) * S, (z - minz) * S)
    box = cv2.boxPoints((c, ((bw + 2.5) * S, (bd + 2.5) * S), math.degrees(r)))
    cv2.fillConvexPoly(ao, np.round(box * 16).astype(np.int32), .55 + min(h, 16) / 40, cv2.LINE_AA, 4)
for x, z, r, m in tr:
    cv2.circle(ao, (int(round((x - minx) * S * 16)), int(round((z - minz) * S * 16))), int(r * 1.3 * S * 16), .6, -1, cv2.LINE_AA, 4)
ao = np.clip(cv2.GaussianBlur(ao, (0, 0), 2.2 * S), 0, 1) * landm
img = np.clip(img.astype(np.float32) * (1 - ao[..., None] * .32), 0, 255).astype(np.uint8)
cv2.imwrite("assets/map-texture.jpg", cv2.cvtColor(img, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 82, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])

d["tex"] = {"w": TW, "h": TH, "size": [round(TW / S, 2), round(TH / S, 2)]}
d["bldg"] = bl
d["trees"] = tr
json.dump(d, open(J, "w"), separators=(",", ":"))
print("texture", TW, TH, "buildings", len(bl), "trees", len(tr))
