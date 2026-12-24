"""Make the bake copy of map3d.js used to pre-render the phone flight (see README-flight.md)."""
import subprocess
s = open("map3d.js").read()
def R(a, b):
    global s
    assert a in s, a
    s = s.replace(a, b, 1)
R('const phone = innerWidth < 760 || matchMedia("(hover: none)").matches;', 'const phone = false;')
R('const small = innerWidth < 760;', 'const small = false;')
R('new THREE.WebGLRenderer({ antialias: !small || devicePixelRatio < 2, powerPreference: "high-performance" })', 'new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })')
R('const t = clock.getElapsedTime();', 'const t = window.__F ? 14 : clock.getElapsedTime();')
R('pickCam(); applyIntro();', 'if (window.__F) { Object.assign(cam, window.__F); intro.k = 0; } else { pickCam(); applyIntro(); }')
R('const k = reduce ? 1 : 1 - Math.exp(-dt * 4.2);', 'const k = (reduce || window.__F) ? 1 : 1 - Math.exp(-dt * 4.2);')
R('if (Math.abs(ox) + Math.abs(oy) > .5) camera.setViewOffset', 'if (window.__F) { ox = 0; oy = VH * .16 * view.shift; }\n    if (Math.abs(ox) + Math.abs(oy) > .5) camera.setViewOffset')
R('blur.render(scene, camera, reduce ? 0 : blur.amount(camera, look, dt));', '''renderer.render(scene, camera);
    if (window.__F) {
      const L = [];
      for (const l of labels) {
        if (!(l.k === "city" || l.k === "home" || l.k === "office")) continue;
        tmp.copy(l.v).project(camera);
        const on = tmp.z < 1 && tmp.x > -1.15 && tmp.x < 1.15 && tmp.y > -1.15 && tmp.y < 1.15;
        let op = on ? Math.max(0, Math.min(1, 1.6 - camera.position.distanceTo(l.v) / 2600)) : 0;
        if (l.k === "office") op = on ? view.focus : 0;
        if (l.k === "home") op *= 1 - view.focus;
        op *= 1 - Math.min(1, flight * 1.6);
        L.push([l.k, l.el.textContent, +((tmp.x + 1) / 2).toFixed(4), +((1 - tmp.y) / 2).toFixed(4), +op.toFixed(3)]);
      }
      window.__L = L; window.__py = view.py; window.__done = (window.__done || 0) + 1;
    }''')
R('const view = Object.assign({}, cam);', 'const view = Object.assign({}, cam); window.__K = K;')
open("/home/claude/bake/map3d-bake.js", "w").write(s)
subprocess.run(["npx", "esbuild", "/home/claude/bake/map3d-bake.js", "--bundle", "--format=esm", "--target=es2020",
                "--outfile=/home/claude/bake/map3d-bake.min.js", "--alias:three=./node_modules/three/build/three.module.js",
                "--alias:three/addons=./node_modules/three/examples/jsm"], check=True)
