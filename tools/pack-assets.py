"""Pack the 3D data smaller and convert the textures to WebP.
bldg*.bin  : uint32 n | int16 x*4, z*4 (n pairs) | uint8 w*10, d*10, h*10, rot/pi*255 (n quads)
trees*.bin : uint32 n | int16 x*4, z*4 (n pairs) | uint8 r*10, kind (n pairs)
Reads the int16 files written by prep-texture.py (bldg.raw.bin / trees.raw.bin)."""
import os, math, numpy as np, cv2

def pack_b(src, dst):
    a = np.fromfile(src, "<i2").reshape(-1, 6).astype(np.float64)
    n = len(a)
    xz = a[:, :2].astype("<i2")
    rot = np.mod(a[:, 5] / 1000, math.pi) / math.pi * 255
    u8 = np.clip(np.round(np.stack([a[:, 2], a[:, 3], a[:, 4], rot], 1)), 0, 255).astype(np.uint8)
    with open(dst, "wb") as f: f.write(np.uint32(n).tobytes()); f.write(xz.tobytes()); f.write(u8.tobytes())
    return n

def pack_t(src, dst):
    a = np.fromfile(src, "<i2").reshape(-1, 4)
    n = len(a)
    with open(dst, "wb") as f:
        f.write(np.uint32(n).tobytes()); f.write(a[:, :2].astype("<i2").tobytes())
        f.write(np.clip(a[:, 2:4], 0, 255).astype(np.uint8).tobytes())
    return n

for s in ("", "-m"):
    if os.path.exists(f"assets/bldg{s}.raw.bin"): print("bldg" + s, pack_b(f"assets/bldg{s}.raw.bin", f"assets/bldg{s}.bin"))
    if os.path.exists(f"assets/trees{s}.raw.bin"): print("trees" + s, pack_t(f"assets/trees{s}.raw.bin", f"assets/trees{s}.bin"))
for name, q in (("map-texture", 80), ("map-outer", 78), ("map-texture-m", 76), ("map-outer-m", 74)):
    im = cv2.imread(f"assets/{name}.jpg")
    if im is not None: cv2.imwrite(f"assets/{name}.webp", im, [cv2.IMWRITE_WEBP_QUALITY, q])
for name in ("sea-dist", "sea-dist-m", "map-outer-mask"):
    im = cv2.imread(f"assets/{name}.png", 0)
    if im is not None: cv2.imwrite(f"assets/{name}.webp", im, [cv2.IMWRITE_WEBP_QUALITY, 90])
