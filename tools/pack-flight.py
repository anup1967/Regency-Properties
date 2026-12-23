"""Pack the pre-rendered phone flight: PNG frames (from the bake) -> small AVIF frames + flight.json."""
import json, sys, os
from PIL import Image
src = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/bake"
W, H = 432, 936
meta = json.load(open(os.path.join(src, "meta-all.json")))
plan = meta["plan"]; rows = {m["i"]: m for m in meta["meta"]}
n = len(plan)
def span(seg, prev_last):
    idx = [i for i, s in enumerate(plan) if s == seg]
    return [prev_last if prev_last is not None else idx[0], idx[-1]]
seg = {}; last = None
for s in ["intro", "a", "b", "c"]:
    seg[s] = span(s, last if s != "intro" else None); last = seg[s][1]
total = 0
for i in range(n):
    im = Image.open(os.path.join(src, "frames", "f%03d.png" % i)).convert("RGB").resize((W, H), Image.LANCZOS)
    out = "assets/flight/f%02d.avif" % i
    im.save(out, "AVIF", quality=45, speed=6); total += os.path.getsize(out)
json.dump({"n": n, "w": W, "h": H, "seg": seg,
           "py": [round(rows[i]["py"]) for i in range(n)],
           "labels": [[l for l in rows[i]["L"] if l[4] > 0.005] for i in range(n)]},
          open("assets/flight/flight.json", "w"), separators=(",", ":"))
print(n, "frames", total // 1024, "KB", seg)
