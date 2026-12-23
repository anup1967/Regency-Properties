# Phone map flight

Phones don't run the live 3D map. They play a pre-rendered flight (`assets/flight/`, `flight.js`).
After changing `map3d.js` or the map data, re-render it:

1. `python3 tools/make-bake-build.py`: writes a bake copy of map3d.js (camera set directly, time frozen,
   frames kept for capture) and bundles it with esbuild to `/home/claude/bake/map3d-bake.min.js`.
2. Serve the site on port 8765, then `python3 tools/bake-flight.py all 540 1170`
   (Playwright + SwiftShader; renders 66 PNG frames and meta-all.json into /home/claude/bake).
3. `python3 tools/pack-flight.py`: writes AVIF frames (432x936, q45) and `assets/flight/flight.json`.
