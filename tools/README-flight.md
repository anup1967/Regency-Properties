# Phone map flight

Phones don't run the live 3D map. They play a pre-rendered flight (`assets/flight/`, `flight.js`).
After changing `map3d.js` or the map data, re-render it:

1. `python3 tools/make-bake-build.py`: writes a bake copy of map3d.js (camera set directly, time frozen,
   frames kept for capture) and bundles it with esbuild to `/home/claude/bake/map3d-bake.min.js`.
2. Serve the site on port 8765, then `python3 tools/bake-flight.py all 1080 2340`
   (Playwright + SwiftShader; renders 66 PNG frames and meta-all.json into /home/claude/bake).
3. `python3 tools/pack-flight.py`: writes scrub frames (540x1170) and full-resolution frames (1080x2340) and `assets/flight/flight.json`.

## Phone video (current phone background)
Phones play the desktop flight as a scroll-scrubbed video (`vflight.js`, `assets/flight/flight.mp4` + `video.json`).
1. Bake build as above, then `python3 tools/bake-flight-video.py all 720 1560` (271 frames into /home/claude/bake/v).
2. Encode: `ffmpeg -framerate 30 -i v/f%03d.png -vf scale=630:1364:flags=lanczos -c:v libx264 -preset slower -profile:v high -pix_fmt yuv420p -crf 30 -g 15 -bf 2 -sc_threshold 0 -movflags +faststart -an assets/flight/flight.mp4`
   (a keyframe every 15 frames keeps scroll jumps quick; about 3.6 MB).
3. Write `video.json` (fps, frame count, segments, altitude and label positions per frame) and `video-poster.webp` from frame 0.
