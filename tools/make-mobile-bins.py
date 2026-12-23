"""Phone-sized copies of the building and tree files: only what phones draw (see map3d.js)."""
import json, numpy as np
d = json.load(open("assets/map3d.json"))
(minx, minz), (maxx, maxz) = d["bounds"]
inside = lambda x, z: (x >= minx) & (x <= maxx) & (z >= minz) & (z <= maxz)
b = np.fromfile("assets/bldg.raw.bin", "<i2").reshape(-1, 6)
b = b[::3]; b = b[inside(b[:, 0] / 4, b[:, 1] / 4)]
b.tofile("assets/bldg-m.raw.bin")
t = np.fromfile("assets/trees.raw.bin", "<i2").reshape(-1, 4)
i = np.arange(len(t))
keep = inside(t[:, 0] / 4, t[:, 1] / 4) & np.where(t[:, 3] == 3, i % 8 == 0, i % 3 == 0)
t[keep].tofile("assets/trees-m.raw.bin")
print("phone buildings", len(b), "phone trees", int(keep.sum()))
