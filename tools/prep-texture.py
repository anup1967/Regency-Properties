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
    r = {"city": 190, "town": 130, "home": 270}.get(l["k"])
    if r:
        cx, cy = (l["p"][0] - minx) * S, (l["p"][1] - minz) * S
        cv2.circle(seed, (int(cx), int(cy)), int(r * S), 1.0, -1, cv2.LINE_AA)
seed = cv2.GaussianBlur(seed, (0, 0), 50 * S)
urban = np.clip(np.maximum(urban, seed * .95) * landm, 0, 1)
runway = np.zeros((TH, TW), np.uint8); lines(d["runway"], runway, 60)
airportw = np.clip(cv2.GaussianBlur(runway.astype(np.float32) / 255, (0, 0), 45 * S) * 6, 0, 1)
airport = airportw > .3

n1, n2, n3 = noise(400), noise(140), noise(40, 3)
plots = noise(22, 2)                                  # open plots, gardens and grounds between societies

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
city, city2, mangrove = C("#D3D0CA"), C("#C4C0B8"), C("#6E8E57")
g = mix(grass, scrub, ss(.35, .7, n1))
g = mix(g, C("#DCCB9E"), ss(.42, .2, n2) * .8)          # dry fields
g = mix(g, forest, ss(.62, .82, n2 * .6 + n1 * .4))
mang = ss(70, 8, dsea) * ss(.3, .55, n2) * (1 - urban * .8)
g = mix(g, mangrove, np.clip(mang, 0, 1))
u = ss(.2, .8, urban + (n3 - .5) * .35 + (n2 - .5) * .2)
g = mix(g, mix(city, city2, n3), u)
# lawns, gardens and playgrounds in the open plots between housing societies
park = ss(.36, .26, plots) * ss(.25, .5, u)
g = mix(g, mix(C("#9DB46E"), C("#B3C485"), n3), park * .85)
# airport grounds: mown grass with stripes along the runway
_rw = d["runway"][0]; _ux, _uz = _rw[-1][0] - _rw[0][0], _rw[-1][1] - _rw[0][1]; _ul = math.hypot(_ux, _uz); _ux, _uz = _ux / _ul, _uz / _ul
_gx, _gz = np.meshgrid(np.arange(TW, dtype=np.float32) / S + minx, np.arange(TH, dtype=np.float32) / S + minz)
_q = -_uz * _gx + _ux * _gz
stripes = (np.sin(_q / 5.0 * math.pi) > 0).astype(np.float32)
grass = mix(C("#A8BB78"), C("#B7C788"), stripes)
g = mix(g, grass, airportw * .92)
g = mix(g, g * .94, n3 * .5)                              # fine grain
beach = ss(4, 0, dsea) * (1 - mang)
g = mix(g, C("#E6D9B6"), beach * .7)

img = np.where(landm[..., None], g, sea)
# soft shading along the coast for a little depth
edge = ss(3, 0, dland) * seam
img = mix(img, img * .85, edge)
img = np.clip(img, 0, 255).astype(np.uint8)

# ---- buildings: a dense city in built-up zones, aligned with the local street direction ----
allroads = np.zeros((TH, TW), np.uint8)
for k, w in (("motorway", 7), ("trunk", 5), ("primary", 3.4), ("secondary", 2.4)):
    lines(d["roads"].get(k, []), allroads, w)
road_near = cv2.dilate(allroads, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(8 * S) | 1, int(8 * S) | 1))) > 0
# street orientation from the structure tensor of the road mask
rf = cv2.GaussianBlur(allroads.astype(np.float32), (0, 0), 2)
gx, gy = cv2.Sobel(rf, cv2.CV_32F, 1, 0), cv2.Sobel(rf, cv2.CV_32F, 0, 1)
sg = 40 * S
jxx, jyy, jxy = (cv2.GaussianBlur(v, (0, 0), sg) for v in (gx * gx, gy * gy, gx * gy))
theta = .5 * np.arctan2(2 * jxy, jxx - jyy)
cluster = noise(90, 3)
bl = []
SP = 7.0                                            # plot spacing, 70 m
for wz in np.arange(minz, maxz, SP):
    for wx in np.arange(minx, maxx, SP):
        x, z = wx + rng.uniform(-2, 2), wz + rng.uniform(-2, 2)
        j, i = int((x - minx) * S), int((z - minz) * S)
        if not (0 <= i < TH and 0 <= j < TW): continue
        if not landm[i, j] or airport[i, j] or road_near[i, j] or dsea[i, j] < 10: continue
        uu = u[i, j]
        if uu < .22 or rng.random() > (uu - .12) * 1.3: continue
        if plots[i, j] < .36: continue
        if math.hypot(x, z) < 14: continue           # keep the office pin clear
        t = cluster[i, j] * .7 + uu * .5 + rng.random() * .3
        if t > 1.0:   h = rng.uniform(8, 12.5)        # 27-40 floor towers
        elif t > .8: h = rng.uniform(4.5, 8)         # 15-26 floors, typical of Ulwe and Kharghar
        elif t > .6: h = rng.uniform(2.2, 4.5)
        else:        h = rng.uniform(1.0, 2.2)
        tower = h > 4.5
        bw = rng.uniform(3.2, 4.6) if tower else rng.uniform(3.5, 5.8)
        bd = rng.uniform(3.2, 4.6) if tower else rng.uniform(3.0, 5.0)
        rot = float(theta[i, j]) + (rng.random() < .5) * math.pi / 2 + rng.normal(0, .04)
        bl.append([x, z, bw, bd, h, rot])

# ---- trees: mangroves along the coast, groves in green areas ----
tr = []
tries = 0
while len(tr) < 15000 and tries < 2500000:
    tries += 1
    x, y = rng.random() * (TW - 1), rng.random() * (TH - 1)
    i, j = int(y), int(x)
    if not landm[i, j] or airport[i, j] or road_near[i, j]: continue
    if u[i, j] > .55 and park[i, j] < .3 and rng.random() > .06: continue
    p = max(mang[i, j] * .9, ss(.62, .85, n2[i, j] * .6 + n1[i, j] * .4) * (1 - urban[i, j]) * .7, park[i, j] * .75, (1 - urban[i, j]) * (.008 + .4 * ss(.6, .82, n3[i, j]) * ss(.45, .7, n2[i, j])))
    if rng.random() > p: continue
    tr.append([round(x / S + minx, 1), round(y / S + minz, 1), round(rng.uniform(1.6, 3.8), 1), 1 if mang[i, j] > .4 else 0])

# ---- villages: small clusters of low houses with gardens across the open countryside ----
vill = np.zeros((TH, TW), np.float32)
nv = 0; tries = 0
road_dist = cv2.distanceTransform((allroads == 0).astype(np.uint8), cv2.DIST_L2, 5) / S
vcs = []
while nv < 360 and tries < 600000:
    tries += 1
    x, y = rng.random() * (TW - 1), rng.random() * (TH - 1)
    i, j = int(y), int(x)
    if not landm[i, j] or airport[i, j] or u[i, j] > .2 or dsea[i, j] < 25 or mang[i, j] > .3: continue
    if (vill[max(0, i - 3):i + 4, max(0, j - 3):j + 4] > 0).any(): continue
    if not (8 < road_dist[i, j] < 45): continue                 # villages grow along the roads
    cx, cz = x / S + minx, y / S + minz
    if math.hypot(cx, cz) < 40: continue
    nv += 1; vcs.append((cx, cz))
    R = rng.uniform(10, 24); n_h = int(R * rng.uniform(1.0, 1.7))
    cv2.circle(vill, (int(x), int(y)), int((R + 4) * S), 1.0, -1, cv2.LINE_AA)
    rot0 = rng.uniform(0, math.pi)
    for _ in range(n_h):
        a_ = rng.uniform(0, 2 * math.pi); r_ = R * math.sqrt(rng.random())
        hx, hz = cx + math.cos(a_) * r_, cz + math.sin(a_) * r_
        jj, ii = int((hx - minx) * S), int((hz - minz) * S)
        if not (0 <= ii < TH and 0 <= jj < TW) or not landm[ii, jj] or road_near[ii, jj]: continue
        bl.append([hx, hz, rng.uniform(1.8, 3.2), rng.uniform(1.6, 2.8), rng.uniform(.5, 1.5) if rng.random() > .15 else rng.uniform(1.6, 2.6), rot0 + rng.normal(0, .25)])
    for _ in range(int(R * .9)):                           # garden trees around the houses
        a_ = rng.uniform(0, 2 * math.pi); r_ = R * (.6 + .6 * rng.random())
        tr.append([round(cx + math.cos(a_) * r_, 1), round(cz + math.sin(a_) * r_, 1), round(rng.uniform(1.5, 3), 1), 0])
vill = cv2.GaussianBlur(vill, (0, 0), 3 * S)
img = np.clip(mix(img.astype(np.float32), C("#D9D3C4"), vill * .3 * landm), 0, 255).astype(np.uint8)

# ---- fill every empty field: farm tracks, jungles, farmhouses and industrial estates ----
from scipy import ndimage
lroads = []
_, (niy, nix) = ndimage.distance_transform_edt(allroads == 0, return_indices=True)
def curve(a, b, bend):
    (ax, az), (bx, bz) = a, b
    mx, mz = (ax + bx) / 2 - (bz - az) * bend, (az + bz) / 2 + (bx - ax) * bend
    return [[round((1 - t) ** 2 * ax + 2 * (1 - t) * t * mx + t * t * bx, 1), round((1 - t) ** 2 * az + 2 * (1 - t) * t * mz + t * t * bz, 1)] for t in np.linspace(0, 1, 9)]
def wpix(x, z): return int((x - minx) * S), int((z - minz) * S)
for (cx, cz) in vcs:                                    # each village joins the nearest main road
    j, i = wpix(cx, cz)
    if 0 <= i < TH and 0 <= j < TW:
        ex, ez = nix[i, j] / S + minx, niy[i, j] / S + minz
        if math.hypot(ex - cx, ez - cz) < 260: lroads.append(curve((cx, cz), (ex, ez), rng.uniform(-.15, .15)))
vca = np.array(vcs)
for a_i, (cx, cz) in enumerate(vcs):                    # and its nearest neighbouring village
    dd_ = np.hypot(vca[:, 0] - cx, vca[:, 1] - cz); dd_[a_i] = 1e9; b_i = int(np.argmin(dd_))
    if a_i < b_i and dd_[b_i] < 230: lroads.append(curve((cx, cz), tuple(vca[b_i]), rng.uniform(-.2, .2)))
lr_mask = np.zeros((TH, TW), np.uint8)
lines(lroads, lr_mask, 2.0)
img = np.clip(mix(img.astype(np.float32), C("#E6DFCD"), (lr_mask > 0).astype(np.float32) * landm * .95), 0, 255).astype(np.uint8)
lr_near = cv2.dilate(lr_mask, np.ones((5, 5), np.uint8)) > 0
# what is still empty becomes jungle or farmland
empty = landm & ~airport & (u < .18) & (mang < .3) & (vill < .05) & ~road_near & ~lr_near
jn = noise(70, 3) * .65 + noise(25, 2) * .35
forest = empty & (jn > .5)
fcol = mix(C("#5C7842"), C("#6E8A4F"), noise(12, 2))
img = np.clip(mix(img.astype(np.float32), fcol, forest.astype(np.float32) * .85), 0, 255).astype(np.uint8)
step_ = max(1, int(8.5 * S))
ys, xs = np.nonzero(forest[::step_, ::step_])
for i, j in zip(ys, xs):
    x = (j * step_ + rng.uniform(0, step_)) / S + minx; z = (i * step_ + rng.uniform(0, step_)) / S + minz
    tr.append([round(x, 1), round(z, 1), round(rng.uniform(3.0, 5.4), 1), 3])
# farmhouses along the new tracks
for l in lroads:
    for k_ in range(1, len(l) - 1):
        if rng.random() < .45:
            (ax, az), (bx, bz) = l[k_ - 1], l[k_ + 1]; nn = math.hypot(bx - ax, bz - az) or 1
            sd = rng.choice([-1, 1]) * rng.uniform(5, 9)
            hx, hz = l[k_][0] - (bz - az) / nn * sd, l[k_][1] + (bx - ax) / nn * sd
            j, i = wpix(hx, hz)
            if 0 <= i < TH and 0 <= j < TW and landm[i, j] and not airport[i, j]:
                bl.append([hx, hz, rng.uniform(2, 3.2), rng.uniform(1.8, 2.8), rng.uniform(.6, 1.3), math.atan2(-(bz - az), bx - ax)])
                tr.append([round(hx + rng.uniform(-5, 5), 1), round(hz + rng.uniform(-5, 5), 1), round(rng.uniform(1.6, 2.8), 1), 0])
# industrial estates beside the highways
hw = np.zeros((TH, TW), np.uint8)
for kk, w in (("motorway", 7), ("trunk", 5)): lines(d["roads"].get(kk, []), hw, w)
hw_dist = cv2.distanceTransform((hw == 0).astype(np.uint8), cv2.DIST_L2, 5) / S
ni_ = 0; tries = 0
while ni_ < 26 and tries < 200000:
    tries += 1
    j, i = int(rng.random() * (TW - 1)), int(rng.random() * (TH - 1))
    if not (empty[i, j] and not forest[i, j] and 12 < hw_dist[i, j] < 40): continue
    ni_ += 1; cx, cz = j / S + minx, i / S + minz; th = float(theta[i, j])
    for _ in range(int(rng.integers(5, 11))):
        ox, oz = rng.uniform(-28, 28), rng.uniform(-16, 16)
        hx, hz = cx + ox * math.cos(th) - oz * math.sin(th), cz + ox * math.sin(th) + oz * math.cos(th)
        jj, ii = wpix(hx, hz)
        if 0 <= ii < TH and 0 <= jj < TW and landm[ii, jj] and not road_near[ii, jj]:
            bl.append([hx, hz, rng.uniform(8, 14), rng.uniform(4.5, 8), rng.uniform(1.2, 2.2), th])
    cv2.circle(img, (j, i), int(34 * S), (196, 192, 184), -1, cv2.LINE_AA)

# ---- airport layout for the 3D scene: terminal, apron and taxiway, north of the runway ----
_cx, _cz = (_rw[0][0] + _rw[-1][0]) / 2, (_rw[0][1] + _rw[-1][1]) / 2
_nx, _nz = (_uz, -_ux) if -_ux < 0 else (-_uz, _ux)
if _nz > 0: _nx, _nz = -_nx, -_nz
def rect(cx, cz, along, across, col, a=1.0):
    pts = [[cx + _ux * sa * along / 2 + _nx * sb * across / 2, cz + _uz * sa * along / 2 + _nz * sb * across / 2] for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    cv2.fillPoly(img, [np.round(px(pts) * 16).astype(np.int32)], col, cv2.LINE_AA, 4)
rect(_cx + _nx * 52, _cz + _nz * 52, 230, 46, (205, 202, 195))                  # apron
rect(_cx + _nx * 22, _cz + _nz * 22, _ul * .9, 5, (150, 146, 140))              # parallel taxiway
for f_ in (-.35, 0, .35): rect(_cx + _ux * _ul * f_ + _nx * 12, _cz + _uz * _ul * f_ + _nz * 12, 5, 22, (150, 146, 140))
rect(_cx + _nx * 86, _cz + _nz * 86, 150, 22, (190, 186, 178))                   # landside forecourt
d["airport"] = {"c": [round(_cx, 1), round(_cz, 1)], "u": [round(_ux, 4), round(_uz, 4)], "n": [round(_nx, 4), round(_nz, 4)], "len": round(_ul, 1)}

# ---- ships: lanes that stay in open water ----
ships = []; tries = 0
while len(ships) < 16 and tries < 60000:
    tries += 1
    j, i = int(rng.random() * (TW - 1)), int(rng.random() * (TH - 1))
    if landm[i, j] or lakes[i, j] or dland[i, j] < 45: continue
    x0, z0 = j / S + minx, i / S + minz
    if any(math.hypot(x0 - s_[0], z0 - s_[1]) < 140 for s_ in ships): continue
    a_ = rng.uniform(0, math.pi * 2); L = rng.uniform(140, 360); ok = True
    for t_ in np.linspace(0, L, 24):
        jj, ii = wpix(x0 + math.cos(a_) * t_, z0 + math.sin(a_) * t_)
        if not (0 <= ii < TH and 0 <= jj < TW) or landm[ii, jj] or dland[ii, jj] < 22: ok = False; break
    if not ok: continue
    kind = ["container", "container", "tanker", "ferry", "boat", "container", "boat", "ferry"][len(ships) % 8]
    ships.append([round(x0, 1), round(z0, 1), round(a_, 3), round(L, 1), kind])
d["ships"] = ships

# ---- street trees lining the main roads in town ----
town_edge = (cv2.dilate(town, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(7 * S) | 1, int(7 * S) | 1))) > 0) & ~(cv2.dilate(allroads, np.ones((3, 3), np.uint8)) > 0)
ys, xs = np.nonzero(town_edge & landm & (u > .3) & ~airport)
pick = rng.choice(len(xs), size=min(3500, len(xs)), replace=False) if len(xs) else []
for k in pick:
    tr.append([round(xs[k] / S + minx, 1), round(ys[k] / S + minz, 1), round(rng.uniform(1.4, 2.4), 1), 2])

# ---- farm-field patchwork and painted tree canopies, so open land reads as countryside from any height ----
cell = 32                                               # units per field plot
gw_, gh_ = int(W / cell) + 2, int(D / cell) + 2
plotv = cv2.resize(rng.random((gh_, gw_)).astype(np.float32), (int(gw_ * cell * S), int(gh_ * cell * S)), interpolation=cv2.INTER_NEAREST)[:TH, :TW]
plotv = cv2.GaussianBlur(plotv, (0, 0), .8)
crops = [C("#C9CC93"), C("#B5BF83"), C("#D8CDA0"), C("#A9B878"), C("#CFC79A")]
fieldc = np.zeros((TH, TW, 3), np.float32)
for k_, cc in enumerate(crops):
    m_ = ((plotv >= k_ / len(crops)) & (plotv < (k_ + 1) / len(crops))).astype(np.float32)
    fieldc += m_[..., None] * cc
rural = landm * (1 - ss(.15, .4, u)) * (1 - airportw) * (1 - mang) * (1 - vill) * (1 - forest)
img = np.clip(mix(img.astype(np.float32), fieldc, rural * .3), 0, 255).astype(np.uint8)
canopy = np.zeros((TH, TW), np.float32)
for x, z, r, m in tr:
    if m == 3: continue
    cv2.circle(canopy, (int(round((x - minx) * S * 16)), int(round((z - minz) * S * 16))), max(1, int(r * 1.15 * S * 16)), 1.0, -1, cv2.LINE_AA, 4)
canopy = cv2.GaussianBlur(canopy, (0, 0), .7) * landm
img = np.clip(mix(img.astype(np.float32), C("#6F8A4E"), canopy * .55), 0, 255).astype(np.uint8)

# ---- contact shadows under buildings and trees, baked into the ground ----
ao = np.zeros((TH, TW), np.float32)
for x, z, bw, bd, h, r in bl:
    c = ((x - minx) * S, (z - minz) * S)
    box = cv2.boxPoints((c, ((bw + 2.5) * S, (bd + 2.5) * S), math.degrees(r)))
    cv2.fillConvexPoly(ao, np.round(box * 16).astype(np.int32), .55 + min(h, 16) / 40, cv2.LINE_AA, 4)
for x, z, r, m in tr:
    if m == 3: continue
    cv2.circle(ao, (int(round((x - minx) * S * 16)), int(round((z - minz) * S * 16))), int(r * 1.3 * S * 16), .6, -1, cv2.LINE_AA, 4)
ao = np.clip(cv2.GaussianBlur(ao, (0, 0), 2.2 * S), 0, 1) * landm
img = np.clip(img.astype(np.float32) * (1 - ao[..., None] * .38), 0, 255).astype(np.uint8)
cv2.imwrite("assets/map-texture.jpg", cv2.cvtColor(img, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 76, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])

# ---- outer ring: the land carries on past the mapped area with sharp towns, roads, forests and fields ----
P = 2600                                               # units added on every side
k = .5
SK = S * k                                             # outer pixels per unit
small_img = cv2.resize(img, (int(TW * k), int(TH * k)), interpolation=cv2.INTER_AREA)
small_m = cv2.resize(landm.astype(np.uint8) * 255, (int(TW * k), int(TH * k)), interpolation=cv2.INTER_AREA)
pp = int(round(P * SK))
sh_, sw_ = small_m.shape
om = cv2.copyMakeBorder(small_m, pp, pp, pp, pp, cv2.BORDER_REPLICATE).astype(np.float32) / 255
OH, OW = om.shape
yy, xx = np.mgrid[0:OH, 0:OW]
dout = np.maximum(np.maximum(pp - xx, xx - (pp + sw_ - 1)), np.maximum(pp - yy, yy - (pp + sh_ - 1))).clip(0).astype(np.float32)
del yy, xx
def onoise(sc, octv=4):
    out = np.zeros((OH, OW), np.float32); amp = 1; tot = 0
    for o in range(octv):
        n_ = max(2, int(max(OW, OH) / (sc * SK / 2 ** o)))
        out += cv2.resize(rng.random((n_, n_)).astype(np.float32), (OW, OH), interpolation=cv2.INTER_CUBIC) * amp; tot += amp; amp *= .5
    return out / tot
on1, on2, on3 = onoise(900), onoise(280), onoise(60, 3)
grow = np.clip(dout / (120 * SK), 0, 1)
g2 = ss(0, 500 * SK, dout)
mb = cv2.GaussianBlur(om, (0, 0), 30 * SK) * (1 - g2) + cv2.GaussianBlur(om, (0, 0), 260 * SK) * g2
outer_land = (mb + (on1 - .5) * .7 * grow + (on2 - .5) * .25 * grow) > .5
inner = dout == 0
land_o = np.where(inner, om > .5, outer_land)
outer_only = land_o & ~inner
dl = cv2.distanceTransform((~land_o).astype(np.uint8), cv2.DIST_L2, 5) / SK
dls = cv2.distanceTransform(land_o.astype(np.uint8), cv2.DIST_L2, 5) / SK
# fields: a patchwork of plots, broken by forests
cellp = int(32 * SK)
pv = cv2.resize(rng.random((OH // cellp + 2, OW // cellp + 2)).astype(np.float32), ((OW // cellp + 2) * cellp, (OH // cellp + 2) * cellp), interpolation=cv2.INTER_NEAREST)[:OH, :OW]
fieldo = np.zeros((OH, OW, 3), np.float32)
for k_, cc in enumerate(crops):
    m_ = ((pv >= k_ / len(crops)) & (pv < (k_ + 1) / len(crops))).astype(np.float32); fieldo += m_[..., None] * cc
fieldo = mix(fieldo, mix(C("#D3D2A4"), C("#BFC48E"), ss(.35, .7, on1)), np.full((OH, OW), .45, np.float32))
forest_o = (on2 * .6 + on3 * .4) > .52
landc = mix(fieldo, mix(C("#62804A"), C("#74905A"), on3), forest_o.astype(np.float32) * .78)
seac = mix(mix(C("#9FC3BE"), C("#7FA9BA"), ss(8, 90, dl)), C("#5F8DA6"), ss(90, 420, dl))
oimg = np.where(land_o[..., None], landc, seac)
oimg = mix(oimg, C("#E6D9B6"), ss(4, 0, dls) * land_o)            # beaches
# towns joined by roads
towns = []; tries = 0
while len(towns) < 46 and tries < 20000:
    tries += 1
    j, i = int(rng.random() * (OW - 1)), int(rng.random() * (OH - 1))
    if not outer_only[i, j] or dls[i, j] < 30: continue
    if dout[i, j] > 2300 * SK: continue
    x, z = j / SK + (minx - P), i / SK + (minz - P)
    if any(math.hypot(x - t_[0], z - t_[1]) < 380 for t_ in towns): continue
    towns.append((x, z, rng.uniform(70, 190)))
def opx(x, z): return int(round((x - (minx - P)) * SK * 16)), int(round((z - (minz - P)) * SK * 16))
urb_o = np.zeros((OH, OW), np.float32)
for x, z, r in towns:                                   # irregular towns: a cluster of overlapping blobs
    for _ in range(int(rng.integers(5, 10))):
        a_ = rng.uniform(0, 2 * math.pi); r_ = r * rng.uniform(0, .85)
        cv2.circle(urb_o, opx(x + math.cos(a_) * r_, z + math.sin(a_) * r_), int(r * rng.uniform(.25, .55) * SK * 16), 1.0, -1, cv2.LINE_AA, 4)
urb_o = np.clip(cv2.GaussianBlur(urb_o, (0, 0), 14 * SK) * (.75 + .8 * (onoise(80, 3) - .5)), 0, 1) * outer_only
# towns are painted with a real tile of Navi Mumbai's city texture, not a flat grey
ub = cv2.resize(u.astype(np.float32), (sw_, sh_), interpolation=cv2.INTER_AREA)
T_ = 192
win = cv2.boxFilter(ub, -1, (T_, T_))
cy_, cx_ = np.unravel_index(np.argmax(win[T_ // 2:-T_ // 2, T_ // 2:-T_ // 2]), win[T_ // 2:-T_ // 2, T_ // 2:-T_ // 2].shape)
tile = small_img[cy_:cy_ + T_, cx_:cx_ + T_].astype(np.float32)
tile = np.concatenate([tile, tile[:, ::-1]], 1); tile = np.concatenate([tile, tile[::-1]], 0)       # mirror so it tiles seamlessly
cityc = np.tile(tile, (OH // tile.shape[0] + 1, OW // tile.shape[1] + 1, 1))[:OH, :OW]
oimg = mix(oimg, cityc, ss(.3, .55, urb_o))
# outer roads: each town to its two nearest towns, and the nearest few to the map's edge roads
oroads = []
ta = np.array([(t_[0], t_[1]) for t_ in towns])
for a_i, (x, z, r) in enumerate(towns):
    dd_ = np.hypot(ta[:, 0] - x, ta[:, 1] - z); dd_[a_i] = 1e9
    for b_i in np.argsort(dd_)[:2]:
        if a_i < b_i and dd_[b_i] < 1500: oroads.append(curve((x, z), tuple(ta[b_i]), rng.uniform(-.12, .12)))
edge_roads = [p_ for kk in ("motorway", "trunk", "primary") for l in d["roads"].get(kk, []) for p_ in (l[0], l[-1])
              if min(p_[0] - minx, maxx - p_[0], p_[1] - minz, maxz - p_[1]) < 6]
used = {}
for p_ in edge_roads:
    dd_ = np.hypot(ta[:, 0] - p_[0], ta[:, 1] - p_[1]); b_i = int(np.argmin(dd_))
    if dd_[b_i] < 1000 and used.get(b_i, 0) < 2 and not any(math.hypot(p_[0] - q_[0], p_[1] - q_[1]) < 120 for q_ in used.get(("p", b_i), [])):
        used[b_i] = used.get(b_i, 0) + 1; used.setdefault(("p", b_i), []).append(p_)
        oroads.append(curve(tuple(p_), tuple(ta[b_i]), rng.uniform(-.1, .1)))
omask = np.zeros((OH, OW), np.uint8)
for l in oroads:
    cv2.polylines(omask, [np.array([opx(x, z) for x, z in l], np.int32)], False, 255, max(2, int(6 * SK)), cv2.LINE_AA, 4)
oimg = mix(oimg, C("#F2EDE1"), (omask > 0).astype(np.float32) * land_o * (1 - inner))
# tree canopies and building speckle, so the far country stays crisp
canop = (rng.random((OH, OW)) < .06) & land_o & ~inner & (urb_o < .3)
oimg = mix(oimg, C("#56713F"), canop.astype(np.float32) * .7)
specks = (rng.random((OH, OW)) < .22) & (urb_o > .45)
oimg = mix(oimg, C("#A9A49C"), specks.astype(np.float32) * .6)
# a short blend across the seam so the map's own edge carries on outwards
rep_ = cv2.copyMakeBorder(small_img, pp, pp, pp, pp, cv2.BORDER_REPLICATE).astype(np.float32)
rep_ok = land_o == (cv2.copyMakeBorder(small_m, pp, pp, pp, pp, cv2.BORDER_REPLICATE) > 127)
oimg = mix(oimg, rep_, (1 - ss(0, 50 * SK, dout)) * rep_ok)
oimg[pp:pp + sh_, pp:pp + sw_] = small_img
oimg = np.clip(oimg, 0, 255).astype(np.uint8)
om = (land_o * 255).astype(np.uint8)
FW = 3072
oimg = cv2.resize(oimg, (FW, int(FW * OH / OW)), interpolation=cv2.INTER_AREA)
om = cv2.resize(om, (1536, int(1536 * OH / OW)), interpolation=cv2.INTER_AREA)
cv2.imwrite("assets/map-outer.jpg", cv2.cvtColor(oimg, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 74, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
cv2.imwrite("assets/map-outer-mask.png", om)
# 3D: buildings in the outer towns, and trees in outer forests near the map
for x, z, r in towns:
    for _ in range(int(r * 1.6)):
        a_ = rng.uniform(0, 2 * math.pi); r_ = r * math.sqrt(rng.random()) * .9
        hx, hz = x + math.cos(a_) * r_, z + math.sin(a_) * r_
        bl.append([hx, hz, rng.uniform(3, 6), rng.uniform(3, 5.5), rng.uniform(1, 4.5) if rng.random() > .2 else rng.uniform(4.5, 9), rng.uniform(0, 3.14)])
ys, xs = np.nonzero(forest_o & outer_only & (dout < 900 * SK) & (rng.random((OH, OW)) < .012))
for i, j in zip(ys, xs):
    tr.append([round(j / SK + (minx - P), 1), round(i / SK + (minz - P), 1), round(rng.uniform(2.4, 4.6), 1), 3])
lroads += oroads
d["lroads"] = lroads
d["outer"] = {"min": [round(minx - P, 2), round(minz - P, 2)], "size": [round(TW / S + 2 * P, 2), round(TH / S + 2 * P, 2)]}

# distance from the shore across the water (0 = shoreline, 255 = 40 units out), for surf and foam in the water shader
sd_ = np.clip(dland / 40.0, 0, 1) * (~landm)
cv2.imwrite("assets/sea-dist.png", cv2.resize((sd_ * 255).astype(np.uint8), (1536, int(1536 * TH / TW)), interpolation=cv2.INTER_AREA))

d["tex"] = {"w": TW, "h": TH, "size": [round(TW / S, 2), round(TH / S, 2)]}
# buildings go to a compact binary file: int16 x*4, z*4, w*10, d*10, h*10, rot*1000
arr = np.array([[x * 4, z * 4, w * 10, dd * 10, h * 10, r * 1000] for x, z, w, dd, h, r in bl])
arr = np.round(arr).astype("<i2")
rng.shuffle(arr)                                     # shuffled, so phones can take an even subset
arr.tofile("assets/bldg.raw.bin")
d.pop("bldg", None)
d["bldgCount"] = len(arr)
# trees go to a compact binary file too: int16 x*4, z*4, r*10, kind
tarr = np.round(np.array([[x * 4, z * 4, r * 10, m] for x, z, r, m in tr])).astype("<i2")
rng.shuffle(tarr)
tarr.tofile("assets/trees.raw.bin")
d.pop("trees", None)
d["treeCount"] = len(tarr)
json.dump(d, open(J, "w"), separators=(",", ":"))
print("texture", TW, TH, "buildings", len(bl), "trees", len(tr))

# lighter textures for phones
for src, dst, w_ in (("assets/map-texture.jpg", "assets/map-texture-m.jpg", 1600), ("assets/map-outer.jpg", "assets/map-outer-m.jpg", 1400)):
    im_ = cv2.imread(src); cv2.imwrite(dst, cv2.resize(im_, (w_, int(w_ * im_.shape[0] / im_.shape[1])), interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 74, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
im_ = cv2.imread("assets/sea-dist.png", 0); cv2.imwrite("assets/sea-dist-m.png", cv2.resize(im_, (768, int(768 * im_.shape[0] / im_.shape[1])), interpolation=cv2.INTER_AREA))

import subprocess; subprocess.run(["python3", "tools/make-mobile-bins.py"], check=True)
subprocess.run(["python3", "tools/pack-assets.py"], check=True)
