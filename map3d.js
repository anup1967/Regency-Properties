/* =====================================================================
   Regency Properties — 3D map of Ulwe and Navi Mumbai
   Built from OpenStreetMap data (assets/map3d.json, © OpenStreetMap contributors).
   three.js renders the land, sea, roads, Atal Setu and the airport;
   GSAP ScrollTrigger flies the camera as the visitor scrolls.
   If WebGL is unavailable, app.js falls back to the flat SVG map.
   ===================================================================== */
import * as THREE from "three";
import { makeMotionBlur } from "./mblur.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const box = document.getElementById("mapbg");
let blur = null;
const gsap = window.gsap, ST = window.ScrollTrigger;

window.map3dPending = true;      // tells app.js not to load the flat fallback map while this one is getting ready
function fail() { window.map3dPending = false; document.documentElement.classList.remove("map3d"); window.loadSvgMap && window.loadSvgMap(); }

// let the page finish loading and settle before the map starts its heavy work
const afterLoad = () => new Promise((r) => (document.readyState === "complete" ? r() : addEventListener("load", r, { once: true })));
const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 700 }) : setTimeout(r, 120)));
const tick = () => new Promise((r) => setTimeout(r, 0));          // yield to the browser between build steps

async function start() {
  if (!box) return;
  const phone = innerWidth < 760 || matchMedia("(hover: none)").matches;
  if (phone) { await afterLoad(); await idle(); }
  const test = document.createElement("canvas");
  if (!(test.getContext("webgl2") || test.getContext("webgl"))) return fail();
  let data;
  const small = innerWidth < 760;
  // start every download at once
  const sfx = small ? "-m" : "";
  const pBld = fetch("assets/bldg" + sfx + ".bin").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  const pTrees = fetch("assets/trees" + sfx + ".bin").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  try { data = await (await fetch("assets/map3d.json")).json(); } catch (e) { return fail(); }

  document.documentElement.classList.add("map3d");
  box.innerHTML = "";

  /* ---------- renderer, scene, camera ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: !small || devicePixelRatio < 2, powerPreference: "high-performance" });
  renderer.setPixelRatio(phone ? 1 : Math.min(devicePixelRatio, 1.75));  // phones: fixed density (steady, no flicker); desktop: tuned live
  // phones: size the canvas once to the full screen and ignore the address bar sliding in and out
  // the full ("large") viewport height, measured with a 100lvh probe; the canvas is sized to it on phones
  const lvh = () => { const p = document.createElement("div"); p.style.cssText = "position:fixed;top:0;width:0;height:100lvh;visibility:hidden"; document.body.appendChild(p); const h = p.offsetHeight; p.remove(); return Math.max(h || 0, innerHeight); };
  let VW = innerWidth, VH = phone ? lvh() : innerHeight;
  const stableSize = () => {
    if (!phone) { VW = innerWidth; VH = innerHeight; return true; }
    if (innerWidth !== VW) { VW = innerWidth; VH = lvh(); return true; }   // rotation
    if (innerHeight > VH) { VH = innerHeight; return true; }
    return false;                                                         // address bar moved: ignore
  };
  renderer.setSize(VW, VH);
  if (phone) box.style.height = VH + "px";
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  box.appendChild(renderer.domElement);

  const IVORY = new THREE.Color("#F6F1E6");
  const scene = new THREE.Scene();
  const sky = document.createElement("canvas"); sky.width = 2; sky.height = 256;
  const sg = sky.getContext("2d"), grd = sg.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, "#D5E3EA"); grd.addColorStop(.55, "#EAEFEC"); grd.addColorStop(1, "#F6F1E6");
  sg.fillStyle = grd; sg.fillRect(0, 0, 2, 256);
  const skyTex = new THREE.CanvasTexture(sky); skyTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = skyTex;
  scene.fog = new THREE.Fog(IVORY, 1800, 5200);

  const camera = new THREE.PerspectiveCamera(38, VW / VH, 5, 22000);

  scene.add(new THREE.HemisphereLight("#F1F6F8", "#B9A47C", 1.05));
  const sun = new THREE.DirectionalLight("#FFF0D6", 1.9);
  sun.position.set(-900, 1400, 700);
  if (!small) {                               // soft building and tree shadows on larger screens
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -1500, right: 1500, top: 1500, bottom: -1500, near: 100, far: 4000 });
    sun.shadow.bias = -.0004; sun.shadow.normalBias = 1.5;
    renderer.shadowMap.autoUpdate = false;       // the city doesn't move: draw its shadows once, not every frame
  }
  scene.add(sun);

  /* ---------- helpers ---------- */
  const toShape = (rings) => {
    const s = new THREE.Shape(rings[0].map(([x, z]) => new THREE.Vector2(x, -z)));
    rings.slice(1).forEach((h) => s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z)))));
    return s;
  };
  const ribbon = (pts, w, y) => {           // flat strip along a polyline
    const pos = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const [x, z] = pts[i];
      pos.push(x - dz * w / 2, y, z + dx * w / 2, x + dz * w / 2, y, z - dx * w / 2);
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const ribbons = (lines, w, y) => mergeGeometries(lines.filter((l) => l.length > 1).map((l) => ribbon(l, w, y)));

  /* ---------- painted texture: sea depth, mudflats, mangroves, towns (tools/prep-texture.py) ---------- */
  const [[minX, minZ], [maxX, maxZ]] = data.bounds;
  const W = maxX - minX, D = maxZ - minZ;
  const [TX, TZ] = data.tex ? data.tex.size : [W, D];
  let tex = null;
  let outer = null, omask = null;
  const TL = new THREE.TextureLoader();
  let sdist = null;                                   // light textures first; the sharp ones swap in after the first frame
  [tex, outer, omask, sdist] = await Promise.all(["assets/map-texture-m.webp", "assets/map-outer-m.webp", "assets/map-outer-mask.webp", "assets/sea-dist-m.webp"].map((u) => TL.loadAsync(u).catch(() => null)));
  if (outer) outer.colorSpace = THREE.SRGBColorSpace;
  const O = data.outer || { min: [minX, minZ], size: [W, D] };
  if (tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  // spread big instanced sets over map tiles, so tiles off screen are skipped by the GPU
  const TILE = 1500;
  const instTiled = (geo, mat, list, place, opts = {}) => {
    const m = new Map();
    for (const it of list) { const k = Math.floor(it[0] / TILE) * 1000 + Math.floor(it[1] / TILE); let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(it); }
    for (const grp of m.values()) {
      const im = new THREE.InstancedMesh(geo, mat, grp.length);
      grp.forEach((it, i) => place(im, i, it));
      im.computeBoundingSphere(); Object.assign(im, opts); scene.add(im);
    }
  };
  const gy = (x, z) => (x < minX || x > maxX || z < minZ || z > maxZ ? 1.2 : 2.2);   // ground height
  const setUV = (g) => {                       // map world x/z onto the texture
    const p = g.attributes.position, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) - minX) / TX; uv[i * 2 + 1] = 1 - (p.getZ(i) - minZ) / TZ; }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  };

  /* ---------- sea: painted depth colours, waves, sun glint and sky reflection ---------- */
  const SUN = new THREE.Vector3(-900, 1400, 700).normalize();
  const seaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uTex: { value: tex }, uHasTex: { value: tex ? 1 : 0 },
      uOuter: { value: outer }, uOMask: { value: omask }, uHasOuter: { value: outer && omask ? 1 : 0 },
      uDist: { value: sdist }, uHasDist: { value: sdist ? 1 : 0 },
      uOMin: { value: new THREE.Vector2(O.min[0], O.min[1]) }, uOSize: { value: new THREE.Vector2(O.size[0], O.size[1]) },
      uMin: { value: new THREE.Vector2(minX, minZ) }, uSize: { value: new THREE.Vector2(TX, TZ) },
      uDeep: { value: new THREE.Color("#5F8DA6") }, uSky: { value: new THREE.Color("#E9F0F2") }, uSun: { value: SUN },
      uFog: { value: IVORY }, uFogNear: { value: 1800 }, uFogFar: { value: 5200 },
    },
    vertexShader: `varying vec3 vW; varying float vD; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vec4 mv=viewMatrix*w; vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
    defines: small ? { LITE: 1 } : {},
    fragmentShader: `uniform float uTime,uHasTex,uHasOuter,uHasDist,uFogNear,uFogFar; uniform sampler2D uTex,uOuter,uOMask,uDist; uniform vec2 uMin,uSize,uOMin,uOSize; uniform vec3 uDeep,uSky,uSun,uFog;
      varying vec3 vW; varying float vD;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), u.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), u.x), u.y); }
      // layered moving noise plus a long swell: reads as wind-blown harbour water rather than a pattern
      float waves(vec2 p){ float t = uTime;
        float h = vnoise(p * .045 + vec2(t * .11, t * .07)) * .55 + vnoise(p * .11 - vec2(t * .17, -t * .13)) * .28;
        #ifndef LITE
        h += vnoise(p * .29 + vec2(-t * .31, t * .23)) * .12 + vnoise(p * .71 + vec2(t * .5, t * .41)) * .05;
        #endif
        return h + sin(dot(p, vec2(.016, .011)) + t * .6) * .18; }
      void main(){
        vec2 uv = (vW.xz - uMin) / uSize;
        vec3 base = uDeep; float land = 0., sd = 1.;
        bool inside = uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.;
        if (uHasTex > .5 && inside) {
          base = texture2D(uTex, vec2(uv.x, 1. - uv.y)).rgb;
          if (uHasDist > .5) sd = texture2D(uDist, vec2(uv.x, 1. - uv.y)).r;
        } else if (uHasOuter > .5) {        // beyond the mapped area: land and sea carry on
          vec2 ou0 = (vW.xz - uOMin) / uOSize, ou = clamp(ou0, .001, .999);
          base = texture2D(uOuter, vec2(ou.x, 1. - ou.y)).rgb;
          land = smoothstep(.35, .65, texture2D(uOMask, vec2(ou.x, 1. - ou.y)).r);
          float past = smoothstep(-.035, 0., max(max(-ou0.x, ou0.x - 1.), max(-ou0.y, ou0.y - 1.)));
          base = mix(base, mix(uDeep, vec3(.70, .74, .55), land), past);
        }
        float water = 1. - land;
        // surface normal from the wave field; detail calms down with distance so it never shimmers
        float e = .9, h = waves(vW.xz);
        float amp = 2.4 * water * (1. - smoothstep(700., 5200., vD) * .75);
        vec3 N = normalize(vec3(-(waves(vW.xz + vec2(e, 0.)) - h) / e * amp, 1., -(waves(vW.xz + vec2(0., e)) - h) / e * amp));
        vec3 V = normalize(cameraPosition - vW), R = reflect(-V, N);
        // water body: the painted depth colour, a little deeper offshore, lighter on the crests
        vec3 body = mix(base * 1.04, base * vec3(.80, .86, .90), smoothstep(.25, 1., sd));
        body += vec3(.04, .08, .07) * max(h - .62, 0.) * 2.5;
        // sky reflection, stronger at grazing angles (Fresnel)
        vec3 sky = mix(vec3(.94, .945, .92), vec3(.72, .83, .90), smoothstep(0., .55, R.y));
        float fres = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 c = mix(body, sky, fres * .8 * water);
        // sun: a tight glint, a broad sheen and a little sparkle
        float sr = max(dot(R, uSun), 0.);
        c += vec3(1., .96, .86) * (pow(sr, 240.) * 2.6 + pow(sr, 36.) * .16) * water;
        #ifndef LITE
        c += vec3(1.) * step(.975, vnoise(vW.xz * 1.7 + uTime * 1.8)) * pow(sr, 6.) * .45 * water * (1. - smoothstep(300., 2000., vD));
        #endif
        // surf and foam along every shore, rolling in
        float surf = 1. - smoothstep(0., .2, sd);
        float bands = .5 + .5 * sin(sd * 70. - uTime * 1.5 + vnoise(vW.xz * .08) * 5.);
        float foam = surf * smoothstep(.55, .9, bands * .6 + vnoise(vW.xz * .45 + uTime * .25) * .5) + (1. - smoothstep(0., .04, sd)) * .55;
        c = mix(c, vec3(.97, .98, .97), clamp(foam, 0., 1.) * .7 * water);
        c *= mix(1., .9 + .1 * max(uSun.y, 0.), land);   // land in the outer ring is lit like the map
        float f = smoothstep(uFogNear, uFogFar, vD);
        gl_FragColor = vec4(mix(c, uFog, f), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(O.size[0] * 2.2, O.size[1] * 2.2), seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.set(O.min[0] + O.size[0] / 2, 1.2, O.min[1] + O.size[1] / 2);
  scene.add(sea);

  /* ---------- land, painted with the same texture ---------- */
  const landGeo = mergeGeometries(data.land.map((r) => new THREE.ExtrudeGeometry(toShape(r), { depth: 2.2, bevelEnabled: false })));
  landGeo.rotateX(-Math.PI / 2);
  setUV(landGeo);
  const landMat = tex ? new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }) : new THREE.MeshStandardMaterial({ color: "#E7E0C8", roughness: 1 });
  // fine grain so the ground keeps texture up close (fields, plots, streets)
  landMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vGP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGP = (modelMatrix * vec4(position, 1.)).xz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying vec2 vGP;
      float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
      float gd = vn(vGP * .35) * .5 + vn(vGP * 1.3) * .3 + vn(vGP * 4.1) * .2;
      float plots = step(.5, fract(vGP.x * .06 + vn(vGP * .05) * 2.)) * step(.5, fract(vGP.y * .06 + vn(vGP * .05 + 9.) * 2.));
      diffuseColor.rgb *= .9 + gd * .16 + plots * .025;`);
  };
  const landMesh = new THREE.Mesh(landGeo, landMat); landMesh.receiveShadow = true; scene.add(landMesh);
  // a faint shoreline line
  const coast = new THREE.Group();
  const coastMat = new THREE.LineBasicMaterial({ color: "#3E5A60", transparent: true, opacity: .35 });
  const coastSeg = [];
  const onEdge = (a, b) => [[0, minX], [0, maxX], [1, minZ], [1, maxZ]].some(([k, v]) => Math.abs(a[k] - v) < 1.5 && Math.abs(b[k] - v) < 1.5);
  data.land.forEach((r) => r.forEach((ring) => {      // skip the straight cuts where the data ends; only real shorelines get a line
    let run = [];
    const flush = () => { for (let i = 1; i < run.length; i++) coastSeg.push(run[i - 1][0], 2.4, run[i - 1][1], run[i][0], 2.4, run[i][1]); run = []; };
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q2 = ring[(i + 1) % ring.length];
      if (onEdge(p, q2)) { run.push(p); flush(); continue; }
      run.push(p);
    }
    flush();
  }));
  { const cg = new THREE.BufferGeometry(); cg.setAttribute("position", new THREE.Float32BufferAttribute(coastSeg, 3)); coast.add(new THREE.LineSegments(cg, coastMat)); }   // one draw call for every shoreline
  scene.add(coast);
  if (!tex && data.water.length) {             // lakes are in the texture; draw them only without it
    const wg = mergeGeometries(data.water.map((r) => new THREE.ShapeGeometry(toShape(r))));
    wg.rotateX(-Math.PI / 2); wg.translate(0, 2.35, 0);
    scene.add(new THREE.Mesh(wg, new THREE.MeshBasicMaterial({ color: "#A7BFCA" })));
  }

  /* ---------- buildings in the built-up areas (stylised, placed procedurally) ---------- */
  const m4b = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
  let blist = null;
  try {
    await tick();
    const buf = await pBld; if (!buf) throw 0;
    // packed: uint32 n | int16 x,z (x4) | uint8 w,d,h (x10), rotation (0-255 = 0-pi)
    const n = new DataView(buf).getUint32(0, true), xz = new Int16Array(buf, 4, n * 2), u8 = new Uint8Array(buf, 4 + n * 4, n * 4);
    blist = new Array(n);
    for (let i = 0; i < n; i++) blist[i] = [xz[i * 2] / 4, xz[i * 2 + 1] / 4, u8[i * 4] / 10, u8[i * 4 + 1] / 10, u8[i * 4 + 2] / 10, u8[i * 4 + 3] / 255 * Math.PI];
  } catch (e) { blist = null; }
  if (blist && blist.length) {
    const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, .5, 0);
    // vertex shade: darker at street level, roofs a touch greyer than walls
    const bp = bg.attributes.position, bn = bg.attributes.normal, bc = new Float32Array(bp.count * 3);
    for (let i = 0; i < bp.count; i++) { const k = bn.getY(i) > .5 ? .9 : (bp.getY(i) > .5 ? 1 : .62); bc.set([k, k, k], i * 3); }
    bg.setAttribute("color", new THREE.BufferAttribute(bc, 3));
    const list = blist;
    const bmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 });
    // window rows on the building sides; they fade out with distance so they never shimmer
    bmat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBP; varying vec3 vBN;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBP = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz; vBN = mat3(modelMatrix * instanceMatrix) * normal;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vBP; varying vec3 vBN;")
        .replace("#include <color_fragment>", `#include <color_fragment>
        float side = 1. - step(.5, abs(normalize(vBN).y));
        float yy = (vBP.y - 2.2) * 3.2, hx = (vBP.x + vBP.z) * 2.4;   // a floor every ~3 m
        float row = smoothstep(.5, .56, fract(yy)) * (1. - smoothstep(.9, .96, fract(yy)));
        float col = smoothstep(.12, .2, fract(hx)) * (1. - smoothstep(.8, .88, fract(hx)));
        float fade = 1. - smoothstep(.25, .7, max(fwidth(yy), fwidth(hx)));
        float win = row * col * side * fade * step(.4, vBP.y - 2.2);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.40, .47, .53), win * .6);`);
    };

    // painted residential façades for most; glass and grey for the taller towers
    const pal = ["#F4F1EA", "#ECE6DA", "#E4DED3", "#F7F5F0", "#DDD3C2", "#E9DCCB", "#D9D7D2", "#EFE7DD", "#E3C9AE", "#D8DEE0"].map((c) => new THREE.Color(c));
    const glass = ["#A9BAC6", "#B9C7CF", "#C9D1D4", "#9DAFBC", "#D2D5D3"].map((c) => new THREE.Color(c));
    const tint = new THREE.Color();
    instTiled(bg, bmat, list, (bm, i, [x, z, w, dd, h, r]) => {
      q.setFromAxisAngle(up, r); m4b.compose(v3.set(x, gy(x, z), z), q, sc.set(w, h, dd));
      bm.setMatrixAt(i, m4b);
      const k = Math.abs(Math.round(x * 7 + z * 13));
      const g = h > 8.5 && k % 3 === 0;   // a few glass towers; most societies are painted
      tint.copy((g ? glass : pal)[k % (g ? glass.length : pal.length)]).multiplyScalar(.95 + (k % 11) / 110);
      bm.setColorAt(i, tint);
    }, { castShadow: true, receiveShadow: true });
    // towers get a podium (parking and shops) and a rooftop lift room / water tank
    const towers = list.filter((b) => b[4] > 4.5);
    if (towers.length) {
      const ub = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
      instTiled(ub, new THREE.MeshStandardMaterial({ color: "#D9D2C4", roughness: .85 }), towers, (pod, i, [x, z, w, dd, h, r]) => {
        q.setFromAxisAngle(up, r); m4b.compose(v3.set(x, gy(x, z), z), q, sc.set(w * 1.5, .75, dd * 1.4)); pod.setMatrixAt(i, m4b);
      }, { castShadow: true, receiveShadow: true });
      instTiled(ub, new THREE.MeshStandardMaterial({ color: "#C9C6C0", roughness: .7 }), towers, (roof, i, [x, z, w, dd, h, r]) => {
        q.setFromAxisAngle(up, r); m4b.compose(v3.set(x + .2, gy(x, z) + h, z), q, sc.set(w * .38, .5, dd * .32)); roof.setMatrixAt(i, m4b);
      }, { castShadow: true });
    }
  }
  /* ---------- trees: mangroves along the shore, groves inland ---------- */
  let tlist = data.trees || null;
  try {
    await tick();
    const tbuf = await pTrees; if (!tbuf) throw 0;
    // packed: uint32 n | int16 x,z (x4) | uint8 radius (x10), kind
    const n = new DataView(tbuf).getUint32(0, true), xz = new Int16Array(tbuf, 4, n * 2), u8 = new Uint8Array(tbuf, 4 + n * 4, n * 2);
    tlist = new Array(n);
    for (let i = 0; i < n; i++) tlist[i] = [xz[i * 2] / 4, xz[i * 2 + 1] / 4, u8[i * 2] / 10, u8[i * 2 + 1]];
  } catch (e) {}
  if (tlist && tlist.length) {
    const tg = new THREE.IcosahedronGeometry(1, 0), tgJ = new THREE.OctahedronGeometry(1.15, 0);   // jungle trees use a lighter shape
    const list = tlist;
    const tmat = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });
    const mang = [new THREE.Color("#4C6B3B"), new THREE.Color("#567548")], grove = [new THREE.Color("#6E8C4C"), new THREE.Color("#7F9957"), new THREE.Color("#627F45")], street = [new THREE.Color("#7FA055"), new THREE.Color("#8EAE5E")], jungle = [new THREE.Color("#3F5E30"), new THREE.Color("#4A6B37"), new THREE.Color("#55763E")];
    const plant = (tm, i, [x, z, r, m]) => {
      q.setFromAxisAngle(up, x * .37 + z); m4b.compose(v3.set(x, gy(x, z) + r * .5, z), q, sc.set(r, r * (m === 1 ? .55 : m === 3 ? 1.05 : .9), r));
      tm.setMatrixAt(i, m4b); tm.setColorAt(i, m === 1 ? mang[i % 2] : m === 2 ? street[i % 2] : m === 3 ? jungle[i % 3] : grove[i % 3]);
    };
    instTiled(tg, tmat, list.filter((t) => t[3] !== 3), plant);
    instTiled(tgJ, tmat, list.filter((t) => t[3] === 3), plant);                                            // trees don't cast real-time shadows; their shade is baked into the ground
  }

  await tick();
  /* ---------- roads, rail, runway ---------- */
  const roadStyle = { motorway: [7, "#F3EBDA"], trunk: [5, "#F6EFE1"], primary: [3.4, "#FAF5EA"], secondary: [2.2, "#FBF8F1"] };
  Object.entries(roadStyle).forEach(([k, [w, c]], i) => {
    const lines = data.roads[k]; if (!lines || !lines.length) return;
    const casing = { motorway: "#B89C72", trunk: "#B3A58C", primary: "#BDB2A0" }[k];   // darker edge, like a road map
    if (casing) scene.add(new THREE.Mesh(ribbons(lines, w + 2.2, 2.42 + i * .02), new THREE.MeshBasicMaterial({ color: casing, side: THREE.DoubleSide })));
    scene.add(new THREE.Mesh(ribbons(lines, w, 2.5 + i * .02), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })));
  });
  const railMat = new THREE.LineDashedMaterial({ color: "#6E645D", dashSize: 8, gapSize: 6, transparent: true, opacity: .7 });
  { const rs = []; data.rail.forEach((l) => { for (let i = 1; i < l.length; i++) rs.push(new THREE.Vector3(l[i - 1][0], 2.6, l[i - 1][1]), new THREE.Vector3(l[i][0], 2.6, l[i][1])); });
    const rl = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rs), railMat); rl.computeLineDistances(); scene.add(rl); }
  const DS = THREE.DoubleSide;
  data.runway.forEach((l) => {
    scene.add(new THREE.Mesh(ribbon(l, 14, 2.6), new THREE.MeshBasicMaterial({ color: "#B9B3A8", side: DS })));   // shoulder
    scene.add(new THREE.Mesh(ribbon(l, 9, 2.7), new THREE.MeshStandardMaterial({ color: "#4A4643", roughness: .9, side: DS })));
    scene.add(new THREE.Mesh(ribbon(l, .6, 2.76), new THREE.MeshBasicMaterial({ color: "#FFFFFF", side: DS })));
  });
  // runway edge lights
  {
    const pts = [];
    data.runway.forEach((l) => { for (let i = 1; i < l.length; i++) {
      const [ax, az] = l[i - 1], [bx, bz] = l[i], n = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / n, nz = (bx - ax) / n;
      for (let f = 0; f < n; f += 9) { const x = ax + (bx - ax) * f / n, z = az + (bz - az) * f / n; pts.push([x + nx * 5, z + nz * 5], [x - nx * 5, z - nz * 5]); }
    } });
    const rl = new THREE.InstancedMesh(new THREE.SphereGeometry(.45, 6, 4), new THREE.MeshBasicMaterial({ color: "#FFF4D6", toneMapped: false }), pts.length);
    const mm = new THREE.Matrix4(); pts.forEach(([x, z], i) => { mm.makeTranslation(x, 3, z); rl.setMatrixAt(i, mm); }); scene.add(rl);
  }

  /* ---------- Atal Setu: raised gold deck on piers, with moving traffic lights ---------- */
  const atalLines = data.atal.slice().sort((a, b) => b.length - a.length);
  const deck = ribbons(atalLines, 8, 14);
  scene.add(new THREE.Mesh(deck, new THREE.MeshStandardMaterial({ color: "#C49A4E", emissive: "#6B4A12", emissiveIntensity: .3, roughness: .55, side: THREE.DoubleSide })));
  // parapets, a centre median and lamp posts along the sea bridge
  const offsetLine = (l, d) => l.map((p, i) => {
    const a = l[Math.max(0, i - 1)], b = l[Math.min(l.length - 1, i + 1)], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - (b[1] - a[1]) / n * d, p[1] + (b[0] - a[0]) / n * d];
  });
  const parMat = new THREE.MeshBasicMaterial({ color: "#F3EEE4", side: THREE.DoubleSide });
  atalLines.forEach((l) => [-3.8, 3.8].forEach((d) => scene.add(new THREE.Mesh(ribbon(offsetLine(l, d), .5, 14.6), parMat))));
  atalLines.forEach((l) => scene.add(new THREE.Mesh(ribbon(l, .7, 14.15), new THREE.MeshBasicMaterial({ color: "#8E7648", side: THREE.DoubleSide }))));
  const main = atalLines[0];
  const atalCurve = new THREE.CatmullRomCurve3(main.map(([x, z]) => new THREE.Vector3(x, 15, z)));
  const piers = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.2, 1.6, 12.6, 8), new THREE.MeshStandardMaterial({ color: "#B9A27A" }), 140);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 140; i++) { const p = atalCurve.getPointAt(i / 139); m4.makeTranslation(p.x, 7.3, p.z); piers.setMatrixAt(i, m4); }
  scene.add(piers);
  {
    const NL = 90, poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(.18, .22, 5, 5), new THREE.MeshStandardMaterial({ color: "#E8E3D8" }), NL * 2);
    const glow = new THREE.InstancedMesh(new THREE.SphereGeometry(.55, 8, 6), new THREE.MeshBasicMaterial({ color: "#FFE6B0", toneMapped: false }), NL * 2);
    const tg = new THREE.Vector3();
    for (let i = 0; i < NL; i++) {
      const u = (i + .5) / NL, p = atalCurve.getPointAt(u); atalCurve.getTangentAt(u, tg);
      [-3.6, 3.6].forEach((d, j) => {
        const x = p.x - tg.z * d, z = p.z + tg.x * d;
        m4.makeTranslation(x, 16.5, z); poles.setMatrixAt(i * 2 + j, m4);
        m4.makeTranslation(x, 19.1, z); glow.setMatrixAt(i * 2 + j, m4);
      });
    }
    scene.add(poles, glow);
  }
  const CARS = reduce ? 0 : small ? 24 : 56;

  /* ---------- city traffic: head and tail lights moving along the main roads ---------- */
  const tracks = [];
  ["motorway", "trunk", "primary"].forEach((k) => (data.roads[k] || []).forEach((l) => {
    if (l.length < 2) return;
    const cum = [0];
    for (let i = 1; i < l.length; i++) cum.push(cum[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
    if (cum[cum.length - 1] > 60) tracks.push({ l, cum, len: cum[cum.length - 1] });
  }));
  const totalLen = tracks.reduce((a, t) => a + t.len, 0);
  const NCAR = reduce ? 0 : small ? 140 : 420;
  const carsC = [];
  for (let i = 0; i < NCAR; i++) {               // pick roads in proportion to their length
    let r = ((i * 0.6180339887) % 1) * totalLen, ti = 0;
    while (ti < tracks.length - 1 && r > tracks[ti].len) { r -= tracks[ti].len; ti++; }
    carsC.push({ t: tracks[ti], s: r, v: (7 + (i % 7) * 1.6) * (i % 2 ? 1 : -1), side: i % 2 ? 1.1 : -1.1 });
  }
  // a small car model: body, darker glass cabin, and head and tail lights that share each car's matrix
  const cbox = (w, h, d, x, y, k) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, 0); const c = new Float32Array(g.attributes.position.count * 3).fill(k); g.setAttribute("color", new THREE.BufferAttribute(c, 3)); return g; };
  const carGeo = mergeGeometries([cbox(1.9, .5, .86, 0, .3, 1), cbox(1.05, .4, .76, -.12, .75, .42)]);
  const lampGeo = (() => {
    const hd = cbox(.08, .16, .7, .96, .36, 1), tl = cbox(.08, .16, .7, -.96, .36, 1);
    const hc = hd.attributes.color.array, tc = tl.attributes.color.array;
    for (let i = 0; i < hc.length; i += 3) { hc.set([1, .93, .72], i); tc.set([1, .22, .16], i); }
    return mergeGeometries([hd, tl]);
  })();
  const NV = CARS + NCAR;
  const carMesh = new THREE.InstancedMesh(carGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, metalness: .25 }), Math.max(1, NV));
  const lampMesh = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), Math.max(1, NV));
  const carCols = ["#F3F3F1", "#F3F3F1", "#BFC4C8", "#2B2C30", "#9E2B25", "#2F4F7A", "#E7C33F", "#8A8F93", "#F3F3F1", "#5A6B4E"].map((c) => new THREE.Color(c));
  for (let i = 0; i < NV; i++) carMesh.setColorAt(i, carCols[(i * 7) % carCols.length]);   // includes Mumbai's yellow taxis
  carMesh.count = lampMesh.count = NV;
  scene.add(carMesh, lampMesh);
  const carM = new THREE.Matrix4(), carQ = new THREE.Quaternion(), carP = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), YAX = new THREE.Vector3(0, 1, 0), tan = new THREE.Vector3();
  const placeCar = (i, x, y, z, heading) => {
    carQ.setFromAxisAngle(YAX, heading); carM.compose(carP.set(x, y, z), carQ, ONE);
    carMesh.setMatrixAt(i, carM); lampMesh.setMatrixAt(i, carM);
  };
  const posOn = (c, s) => {
    const { l, cum, len } = c.t; s = ((s % len) + len) % len;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < s) lo = m; else hi = m; }
    const f = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1), a = l[lo], b = l[hi];
    const dx = b[0] - a[0], dz = b[1] - a[1], n = Math.hypot(dx, dz) || 1;
    const hd = Math.atan2(-dz, dx) + (c.v < 0 ? Math.PI : 0);
    return [a[0] + dx * f - dz / n * c.side, a[1] + dz * f + dx / n * c.side, hd];
  };

  await tick();
  /* ---------- local roads and farm tracks linking villages, and the roads beyond the mapped area ---------- */
  if (data.lroads && data.lroads.length) {
    const ins = data.lroads.filter((l) => l.every(([x, z]) => gy(x, z) > 2)), out = data.lroads.filter((l) => !l.every(([x, z]) => gy(x, z) > 2));
    if (ins.length) scene.add(new THREE.Mesh(ribbons(ins, 2.2, 2.44), new THREE.MeshBasicMaterial({ color: "#EFE9DA", side: THREE.DoubleSide })));
    if (out.length) scene.add(new THREE.Mesh(ribbons(out, 5, 1.35), new THREE.MeshBasicMaterial({ color: "#F1ECDF", side: THREE.DoubleSide })));
  }

  /* ---------- Navi Mumbai International Airport: terminal, apron, tower, hangars and parked aircraft ---------- */
  const AP = data.airport;
  const buildAirport = () => {
    if (!AP) return;
    const [acx, acz] = AP.c, [ux, uz] = AP.u, [nx, nz] = AP.n;
    const at = (a, b) => [acx + ux * a + nx * b, acz + uz * a + nz * b];
    const ang = Math.atan2(-uz, ux);                          // local x runs along the runway
    const grp = new THREE.Group(); grp.position.set(acx, 2.2, acz); grp.rotation.y = ang; scene.add(grp);
    // in the group's frame: x = along the runway, z = -n (north is local -z when n points north)
    const L = (a, b) => [a, -b];
    const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .6, ...o });
    const put = (geo, m, a, y, b, cast = true) => { const me = new THREE.Mesh(geo, m); const [lx, lz] = L(a, b); me.position.set(lx, y, lz); me.castShadow = cast; me.receiveShadow = true; grp.add(me); return me; };
    // terminal: glass hall under a white lotus-petal roof
    put(new THREE.BoxGeometry(150, 3.2, 18), mat("#8FA8B5", { metalness: .3, roughness: .25 }), 0, 1.6, 84);
    const roof = new THREE.CylinderGeometry(10, 10, 154, 32, 1, false, 0, Math.PI); roof.rotateZ(Math.PI / 2); roof.scale(1, .32, 1.1);
    put(roof, mat("#F5F3EE"), 0, 3.2, 84);
    [-52, 0, 52].forEach((a) => { const p = new THREE.SphereGeometry(16, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2); p.scale(1, .3, .75); put(p, mat("#FBFAF6"), a, 3.4, 84); });
    put(new THREE.BoxGeometry(150, .3, 22), mat("#BDB7AC"), 0, .2, 98, false);           // forecourt
    // jet bridges and parked aircraft at the gates
    for (let i = 0; i < 6; i++) {
      const a = -62 + i * 25;
      put(new THREE.BoxGeometry(1.6, 1.4, 9), mat("#D9D6CF"), a, 2.2, 70);
      const pl = makePlane(); pl.scale.setScalar(.42); grp.add(pl);
      const [lx, lz] = L(a, 58); pl.position.set(lx, .9, lz); pl.rotation.y = -Math.PI / 2;   // nose towards the terminal
      pl.children.slice(3).forEach((m) => (m.visible = false));
    }
    // control tower
    put(new THREE.CylinderGeometry(1.5, 2.2, 24, 16), mat("#EDEAE3"), 92, 12, 70);
    put(new THREE.CylinderGeometry(3.8, 3, 3.2, 16), mat("#3E5866", { metalness: .4, roughness: .2 }), 92, 25.6, 70);
    put(new THREE.CylinderGeometry(4.2, 4.2, .6, 16), mat("#F5F3EE"), 92, 27.5, 70);
    // hangars with curved roofs
    [-130, -112, -94].forEach((a) => {
      put(new THREE.BoxGeometry(15, 3, 13), mat("#C9CED2"), a, 1.5, 58);
      const hr = new THREE.CylinderGeometry(7.5, 7.5, 13, 20, 1, false, 0, Math.PI); hr.rotateX(Math.PI / 2); hr.rotateZ(Math.PI / 2); hr.scale(1, .45, 1);
      put(hr, mat("#AEB7BE", { metalness: .5, roughness: .4 }), a, 3, 58);
    });
    // apron floodlight masts
    [-80, -20, 40, 100].forEach((a) => { put(new THREE.CylinderGeometry(.2, .25, 9, 6), mat("#9A9A9A"), a, 4.5, 40); const lmp = new THREE.Mesh(new THREE.SphereGeometry(.6, 8, 6), new THREE.MeshBasicMaterial({ color: "#FFF1CC", toneMapped: false })); const [lx, lz] = L(a, 40); lmp.position.set(lx, 9.2, lz); grp.add(lmp); });
  };

  /* ---------- ships in the harbour ---------- */
  const shipObjs = [];
  if (data.ships && !reduce) {
    const vbox = (w, h, d2, x, y, z, col) => { const g = new THREE.BoxGeometry(w, h, d2); g.translate(x, y, z); const c = new THREE.Color(col), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g; };
    const hull = (len, beam, h, col, deck) => {
      const sh = new THREE.Shape([[-len / 2, -beam / 2], [len * .3, -beam / 2], [len / 2, 0], [len * .3, beam / 2], [-len / 2, beam / 2]].map(([a, b]) => new THREE.Vector2(a, b)));
      const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2);
      g.deleteAttribute("uv"); const c = new THREE.Color(col), c2 = new THREE.Color(deck), p = g.attributes.position, a = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const cc = p.getY(i) > h - .01 ? c2 : c; a.set([cc.r, cc.g, cc.b], i * 3); }
      g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g;
    };
    const strip = (g) => { g.deleteAttribute("uv"); return g; };
    const CC = ["#B5442F", "#2E5E8C", "#D9A441", "#3E7D4F", "#8C8C8C", "#C76E2A", "#5B6C8F"];
    const build = (kind, seed) => {
      const parts = [];
      if (kind === "container") {
        parts.push(hull(30, 5.4, 2.2, "#2F3A48", "#8A3A2C"));
        for (let r = 0; r < 7; r++) for (let st = 0; st < 2; st++) parts.push(strip(vbox(2.6, .9, 4.6, -7 + r * 2.9, 2.65 + st * .92, 0, CC[(r * 3 + st + seed) % CC.length])));
        parts.push(strip(vbox(3, 4, 4.4, -12, 4.2, 0, "#F3F1EC")));
      } else if (kind === "tanker") {
        parts.push(hull(32, 5.8, 2.4, "#7A2A22", "#6E6A5E"));
        parts.push(strip(vbox(18, .5, 2.6, 2, 2.65, 0, "#8E8A7C")));
        parts.push(strip(vbox(3.4, 4.2, 4.8, -12.5, 4.5, 0, "#F3F1EC")));
      } else if (kind === "ferry") {
        parts.push(hull(18, 5, 2, "#F4F2EE", "#E8E4DC"));
        parts.push(strip(vbox(12, 1.6, 4.4, -1, 2.8, 0, "#F7F6F2")), strip(vbox(12.1, .5, 4.5, -1, 2.6, 0, "#4C6D86")), strip(vbox(8, 1.4, 3.8, -2, 4.3, 0, "#F7F6F2")), strip(vbox(18.1, .35, 5.05, 0, 1.4, 0, "#7A2A22")));
      } else {
        parts.push(hull(7, 2.4, 1.1, "#FAFAF8", "#E9E3D6"));
        parts.push(strip(vbox(2.4, 1, 1.8, -.8, 1.6, 0, "#FAFAF8")));
      }
      const g = mergeGeometries(parts.map((x) => x.index ? x.toNonIndexed() : x));
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55 }));
      const len = kind === "boat" ? 7 : kind === "ferry" ? 18 : 31;
      const wakeShape = new THREE.Shape([new THREE.Vector2(-len / 2, 0), new THREE.Vector2(-len / 2 - len * 1.4, -len * .18), new THREE.Vector2(-len / 2 - len * 1.4, len * .18)]);
      const wake = new THREE.Mesh(new THREE.ShapeGeometry(wakeShape), new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: .2, depthWrite: false }));
      wake.rotation.x = -Math.PI / 2; wake.position.y = .35;
      const gr = new THREE.Group(); gr.add(m, wake); gr.userData.wake = wake; return gr;
    };
    data.ships.forEach(([x, z, a, L, kind], i) => {
      const g = build(kind, i); scene.add(g);
      shipObjs.push({ g, x, z, a, L, v: kind === "boat" ? 7 : kind === "ferry" ? 5 : 2.6, ph: i * 1.7 });
    });
  }

  /* ---------- a helicopter crosses the city once every two minutes ---------- */
  const heli = new THREE.Group();
  {
    const hm = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .45, ...o });
    const add = (geo, m, x, y, z) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); heli.add(me); return me; };
    const body = new THREE.SphereGeometry(2.2, 20, 14); body.scale(1.9, 1, 1); add(body, hm("#7A2A22"), 0, 0, 0);
    const glass = new THREE.SphereGeometry(1.6, 16, 12); glass.scale(1.2, .9, 1.05); add(glass, hm("#2E4250", { metalness: .5, roughness: .15 }), 2.3, .4, 0);
    const boom = new THREE.CylinderGeometry(.35, .6, 9, 10); boom.rotateZ(Math.PI / 2); add(boom, hm("#F2EFEA"), -7.5, .5, 0);
    add(new THREE.BoxGeometry(1.8, 2.6, .25), hm("#7A2A22"), -11.6, 1.6, 0);
    [-1.3, 1.3].forEach((z) => { add(new THREE.BoxGeometry(6, .2, .25), hm("#3A3A3A"), 0, -2.6, z); add(new THREE.BoxGeometry(.2, 1.6, .2), hm("#3A3A3A"), 1.5, -1.8, z); add(new THREE.BoxGeometry(.2, 1.6, .2), hm("#3A3A3A"), -1.5, -1.8, z); });
    const rotor = new THREE.Group(); rotor.position.set(0, 2.5, 0);
    [0, Math.PI / 2].forEach((r) => { const b = new THREE.Mesh(new THREE.BoxGeometry(22, .12, .8), hm("#2B2B2B")); b.rotation.y = r; rotor.add(b); });
    heli.add(rotor); heli.userData.rotor = rotor;
    const tr2 = new THREE.Group(); tr2.position.set(-11.6, 1.8, .4);
    [0, Math.PI / 2].forEach((r) => { const b = new THREE.Mesh(new THREE.BoxGeometry(3.2, .5, .08), hm("#2B2B2B")); b.rotation.z = r; tr2.add(b); });
    heli.add(tr2); heli.userData.tail = tr2;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(.45, 8, 6), new THREE.MeshBasicMaterial({ color: "#FF3B30", toneMapped: false })); beacon.position.set(0, -1.4, 0); heli.add(beacon); heli.userData.beacon = beacon;
    heli.scale.setScalar(1.4); heli.visible = false; scene.add(heli);
  }
  let heliPath = null;
  const HELI_PERIOD = 120, HELI_START = 6, HELI_DUR = 36;

  /* ---------- floating clouds over the city ---------- */
  const puffMat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false, opacity: .88 });
  const lowClouds = [];

  /* ---------- the route from Atal Setu to Ulwe, drawn on scroll ---------- */
  const routeCurve = new THREE.CatmullRomCurve3(data.route.map(([x, z]) => new THREE.Vector3(x, 5, z)), false, "catmullrom", .2);
  const routeGeo = new THREE.TubeGeometry(routeCurve, 320, 1.8, 8, false);
  const routeMat = new THREE.MeshStandardMaterial({ color: "#7A2A22", emissive: "#7A2A22", emissiveIntensity: .5 });
  routeMat.depthTest = false; routeMat.transparent = true; routeMat.opacity = .92;   // the route reads like a navigation line over the city
  const route = new THREE.Mesh(routeGeo, routeMat); route.renderOrder = 5; scene.add(route);
  const routeCount = routeGeo.index.count;
  routeGeo.setDrawRange(0, 0);

  /* ---------- office pin ---------- */
  const [px, pz] = data.pin;
  const pin = new THREE.Group(); pin.position.set(px, 3, pz);
  const pinMat = new THREE.MeshStandardMaterial({ color: "#7A2A22", emissive: "#3d0f0b", roughness: .35, metalness: .1 });
  const head = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 20), pinMat); head.position.y = 46;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(8.2, 38, 32, 1, true), pinMat); cone.rotation.x = Math.PI; cone.position.y = 23;
  const dot = new THREE.Mesh(new THREE.SphereGeometry(3.4, 16, 12), new THREE.MeshBasicMaterial({ color: "#F6F1E6" })); dot.position.set(0, 46, 0);
  pin.add(head, cone, dot);
  const rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(new THREE.RingGeometry(10, 12.5, 48), new THREE.MeshBasicMaterial({ color: "#7A2A22", transparent: true, depthTest: false, side: THREE.DoubleSide })); r.rotation.x = -Math.PI / 2; r.position.y = 3; r.renderOrder = 6; pin.add(r); return r; });
  scene.add(pin);

  /* ---------- an aircraft on approach to the airport ---------- */
  const rw = data.runway[0], rA = new THREE.Vector3(rw[0][0], 3, rw[0][1]), rB = new THREE.Vector3(rw[rw.length - 1][0], 3, rw[rw.length - 1][1]);
  const dir = rB.clone().sub(rA).normalize();
  // a twin-engine airliner in a white and maroon livery, with navigation lights; nose points along +x
  const white = new THREE.MeshStandardMaterial({ color: "#F7F7F5", roughness: .32, metalness: .1 });
  const maroon = new THREE.MeshStandardMaterial({ color: "#7A2A22", roughness: .45 });
  const greyM = new THREE.MeshStandardMaterial({ color: "#A7ADB2", roughness: .4, metalness: .5 });
  const flat = (pts, depth) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), { depth, bevelEnabled: false });
  const lamp = (c) => new THREE.Mesh(new THREE.SphereGeometry(.55, 8, 6), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
  let planeGeo = null;
  function makePlane() {
    if (!planeGeo) {
      const W = [], M = [], G = [];
      const at = (geo, x = 0, y = 0, z = 0) => { geo.translate(x, y, z); return geo.index ? geo.toNonIndexed() : geo; };
      const clean = (g) => { ["uv", "uv1", "uv2"].forEach((k) => g.deleteAttribute(k)); return g; };
      const fus = new THREE.CylinderGeometry(2.4, 2.4, 30, 20); fus.rotateZ(Math.PI / 2); W.push(at(fus));
      const nose = new THREE.SphereGeometry(2.4, 20, 14); nose.scale(2.3, 1, 1); W.push(at(nose, 15));
      const cone = new THREE.ConeGeometry(2.4, 10, 20); cone.rotateZ(Math.PI / 2); W.push(at(cone, -20, .5));
      M.push(at(new THREE.BoxGeometry(31, .5, 4.9), -1, .2));
      const wing = flat([[6, 2], [-5, 22], [-8.5, 22], [-4.5, 2], [-4.5, -2], [-8.5, -22], [-5, -22], [6, -2]], .7); wing.rotateX(Math.PI / 2); W.push(at(wing, 0, -1.2));
      const hs = flat([[-17, 1], [-22, 8.5], [-24.5, 8.5], [-23, 1], [-23, -1], [-24.5, -8.5], [-22, -8.5], [-17, -1]], .45); hs.rotateX(Math.PI / 2); W.push(at(hs, 0, 1));
      M.push(at(flat([[-15, 1.5], [-22, 12], [-25.5, 12], [-24.5, 1.5]], .55), 0, 0, -.27));
      [7.5, -7.5].forEach((z) => { const e = new THREE.CylinderGeometry(1.15, 1.0, 5.2, 16); e.rotateZ(Math.PI / 2); G.push(at(e, 3.2, -2.5, z)); });
      planeGeo = [W, M, G].map((arr) => mergeGeometries(arr.map(clean)));
    }
    const g = new THREE.Group();
    g.add(new THREE.Mesh(planeGeo[0], white), new THREE.Mesh(planeGeo[1], maroon), new THREE.Mesh(planeGeo[2], greyM));
    const red = lamp("#FF3B30"), green = lamp("#35D46A"), strobe = lamp("#FFFFFF"), strobe2 = lamp("#FFFFFF");
    red.position.set(-7.5, -1.3, -22.2); green.position.set(-7.5, -1.3, 22.2); strobe.position.set(-25.5, 12.3, 0); strobe2.position.set(-1, -2.6, 0);
    g.add(red, green, strobe, strobe2); g.userData.strobes = [strobe, strobe2];
    scene.add(g); return g;
  }
  const plane = makePlane(), plane2 = makePlane();
  buildAirport();
  heliPath = new THREE.CatmullRomCurve3([
    [1700, 210, -950], [800, 180, -560], [250, 160, -200], [px + 70, 140, pz + 50], [px - 60, 140, pz + 120], [-260, 160, 160], [-950, 180, -120], [-1800, 210, -560],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "catmullrom", .4);

  const approachStart = rA.clone().addScaledVector(dir, -1400).setY(260);

  /* ---------- clouds: a soft layer the camera descends through on arrival and rises back into at the end ---------- */
  const cloudTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d");
    for (let i = 0; i < 26; i++) {               // a cauliflower puff: many soft lobes, denser in the middle
      const a = Math.random() * Math.PI * 2, d = Math.random() * 120;
      const x = 256 + Math.cos(a) * d * 1.4, y = 270 + Math.sin(a) * d * .7, r = 70 + Math.random() * 90;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(.55, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
    }
    const sh = g.createLinearGradient(0, 200, 0, 420);   // a soft grey underside
    sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(120,128,140,.18)");
    g.globalCompositeOperation = "source-atop"; g.fillStyle = sh; g.fillRect(0, 0, 512, 512);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
    puffMat.map = cloudTex; puffMat.needsUpdate = true;
  for (let i = 0, n = small ? 22 : 40; i < n; i++) {
    const sp = new THREE.Sprite(puffMat), sz = 220 + Math.random() * 380;
    sp.scale.set(sz, sz * .62, 1);
    const a = Math.random() * Math.PI * 2, r = 300 + Math.sqrt(Math.random()) * 2300;
    sp.position.set(Math.cos(a) * r, 700 + Math.random() * 600, -300 + Math.sin(a) * r * .9);
    sp.userData.v = 4 + Math.random() * 6; sp.renderOrder = 8; scene.add(sp); lowClouds.push(sp);
  }
  // fly-through cloud layer drawn in screen space: puffs rush past as the camera descends, and gather again as it climbs
  const CLOUD_LO = 2000, CLOUD_HI = 3400;
  const fly = document.createElement("canvas"); fly.className = "cloud-fly"; box.appendChild(fly);
  const fctx = fly.getContext("2d");
  const puffs = Array.from({ length: small ? 30 : 48 }, () => ({
    x: (Math.random() - .5) * 2.6, y: (Math.random() - .5) * 1.7, d: .12 + Math.random() * .95, s: .35 + Math.random() * .5,
  })).sort((a, b) => b.d - a.d);
  let flyW = 0, flyH = 0, flyShown = false;
  const drawClouds = (flight, t) => {
    const r = phone ? 1 : Math.min(devicePixelRatio, 1.25), W2 = VW, H2 = VH;
    if (flyW !== W2 || flyH !== H2) { fly.width = W2 * r; fly.height = H2 * r; flyW = W2; flyH = H2; }
    if (flight <= .001) { if (flyShown) { fctx.clearRect(0, 0, fly.width, fly.height); flyShown = false; } return; }
    flyShown = true;
    fctx.setTransform(r, 0, 0, r, 0, 0); fctx.clearRect(0, 0, W2, H2);
    const img = cloudTex.image, sc = Math.max(W2, H2);
    for (const p of puffs) {
      const z = p.d - (1 - flight) * 1.08;
      if (z <= .03) continue;
      const size = p.s / z * sc * .55, x = W2 / 2 + (p.x + Math.sin(t * .05 + p.d * 9) * .03) / z * W2 * .32, y = H2 / 2 + p.y / z * H2 * .32;
      fctx.globalAlpha = Math.min(1, z / .14) * Math.min(1, (1.3 - z) * 1.6) * .92;
      fctx.drawImage(img, x - size / 2, y - size * .35, size, size * .7);
    }
    fctx.globalAlpha = 1;
  };
  const cloudVeil = document.querySelector(".cloud-veil"), mapVeil = document.querySelector(".map-veil");

  /* ---------- labels (HTML, projected each frame) ---------- */
  const labelLayer = document.createElement("div"); labelLayer.className = "map-labels"; box.appendChild(labelLayer);
  const labels = data.labels.filter((l) => !phone || l.k === "city" || l.k === "home").map((l) => {
    const el = document.createElement("span"); el.className = "mlab " + l.k; el.textContent = l.t; labelLayer.appendChild(el);
    return { el, v: new THREE.Vector3(l.p[0], l.k === "home" ? 70 : 6, l.p[1]), k: l.k };
  });
  const office = document.createElement("span"); office.className = "mlab office"; office.textContent = "Regency Properties"; labelLayer.appendChild(office);
  labels.push({ el: office, v: new THREE.Vector3(px, 74, pz), k: "office" });

  /* ---------- camera choreography ---------- */
  const K = {  // position and look-at target (1 unit = 10 m; x east, z south; Ulwe at 0,0)
    overview: [[700, 1900, 1900], [-250, 0, -450]],
    harbour:  [[-1750, 520, 420], [-500, 0, -260]],
    bridge:   [[-620, 240, 160], [40, 0, -120]],
    airport:  [[ 60, 330, 520], [ 120, 0, -200]],
    office:   [[ px + 240, 270, pz + 430], [ px - 10, 14, pz - 30]],
    orbit:    [[ 760, 520, 260], [ 80, 0, -220]],
    top:      [[  60, 2600, 700], [  0, 0, -350]],
    sky:      [[ 300, 3500, 1500], [-150, 0, -350]],
  };
  const cam = { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0, route: 0, focus: 0, shift: 0 };
  const setK = (k) => { const [[a, b, c], [d, e, f]] = K[k]; return { px: a, py: b, pz: c, tx: d, ty: e, tz: f }; };
  Object.assign(cam, setK("overview"));

  const journey = document.getElementById("journey");
  // three separate camera tracks (before, during and after the journey). Each scroll trigger drives only
  // its own track, and the render loop follows whichever stage is on screen, so a fast scroll or an
  // anchor jump can never leave the camera on the wrong stage.
  const camA = { ...setK("overview"), route: 0, focus: 0, shift: 0 };
  const camB = { ...setK("harbour"), route: 0, focus: 0, shift: 0 };
  const camC = { ...setK("office"), route: 1, focus: 1, shift: 1 };
  let pickCam = () => {};
  if (gsap && ST && !reduce) {
    gsap.registerPlugin(ST);
    ST.config({ ignoreMobileResize: true });
    gsap.timeline({ scrollTrigger: { trigger: document.body, start: "top top", endTrigger: journey || document.body, end: journey ? "top top" : "bottom bottom", scrub: true } })
      .to(camA, { ...setK("harbour"), ease: "none" });
    if (journey) {
      gsap.timeline({ scrollTrigger: { trigger: journey, start: "top top", end: "bottom bottom", scrub: true } })
        .to(camB, { ...setK("bridge"), shift: 1, duration: 1, ease: "power1.inOut" })
        .to(camB, { route: 1, duration: 1.6, ease: "none" }, .4)
        .to(camB, { ...setK("airport"), duration: 1, ease: "power1.inOut" }, 1)
        .to(camB, { ...setK("office"), focus: 1, duration: 1.2, ease: "power2.inOut" }, 2)
        .to({}, { duration: .6 });
      gsap.timeline({ scrollTrigger: { trigger: journey, start: "bottom bottom", endTrigger: document.body, end: "bottom bottom", scrub: true } })
        .to(camC, { ...setK("orbit"), shift: 0, ease: "power1.inOut" })
        .to(camC, { ...setK("top"), focus: 0, ease: "power1.inOut" })
        .to(camC, { ...setK("sky"), ease: "power2.in" });          // back up into the clouds at the end of the page
      let jTop = 0, jH = 0;
      const measure = () => { const r = journey.getBoundingClientRect(); jTop = r.top + scrollY; jH = r.height; };
      measure(); addEventListener("resize", measure); addEventListener("load", measure); setInterval(measure, 2500);
      pickCam = () => {
        const top = jTop - scrollY, bottom = top + jH;      // no layout reads in the frame loop
        Object.assign(cam, top > 0 ? camA : bottom > innerHeight + 1 ? camB : camC);
      };
    } else pickCam = () => Object.assign(cam, camA);
    pickCam();
  } else {
    Object.assign(cam, setK(reduce ? "airport" : "overview")); cam.route = 1; cam.focus = 1;
  }

  /* ---------- warm up before the first frame: upload textures one by one and compile shaders off the main thread ---------- */
  for (const t of [tex, outer, omask, sdist, cloudTex]) { if (t) { renderer.initTexture(t); await tick(); } }
  try { if (renderer.compileAsync) await renderer.compileAsync(scene, camera); } catch (e) {}
  await tick();

  /* ---------- swap in the sharp textures once the map is on screen ---------- */
  const sharpen = async () => {
    const [t2, o2, d2] = await Promise.all(["assets/map-texture.webp", "assets/map-outer.webp", "assets/sea-dist.webp"].map((u) => TL.loadAsync(u).catch(() => null)));
    if (t2 && tex) { t2.colorSpace = THREE.SRGBColorSpace; t2.anisotropy = tex.anisotropy; renderer.initTexture(t2); landMat.map = t2; seaMat.uniforms.uTex.value = t2; tex.dispose(); tex = t2; }
    await tick();
    if (o2 && outer) { o2.colorSpace = THREE.SRGBColorSpace; renderer.initTexture(o2); seaMat.uniforms.uOuter.value = o2; outer.dispose(); outer = o2; }
    if (d2 && sdist) { renderer.initTexture(d2); seaMat.uniforms.uDist.value = d2; sdist.dispose(); sdist = d2; }
  };

  /* ---------- render loop ---------- */
  const clock = new THREE.Clock(); let running = true, last = performance.now();
  const tmp = new THREE.Vector3(), look = new THREE.Vector3(), fwd = new THREE.Vector3();
  const rA6 = rA.clone().setY(6), rB6 = rB.clone().setY(6);
  // the camera eases towards the scroll position instead of jumping, so motion stays fluid
  // arrival: the camera starts above the clouds and descends into the city
  const intro = { k: reduce || !gsap ? 0 : 1 };
  const SKY = setK("sky");
  if (intro.k) gsap.to(intro, { k: 0, duration: 4.2, delay: .25, ease: "power2.inOut" });
  const applyIntro = () => {
    if (intro.k <= 0) return;
    const e = intro.k;
    for (const key of ["px", "py", "pz", "tx", "ty", "tz"]) cam[key] += (SKY[key] - cam[key]) * e;
  };
  applyIntro();
  const view = Object.assign({}, cam);
  const jcard = document.querySelector(".journey-card"), shead = document.querySelector(".site-head");
  let cardR = { right: 0, top: VH }, headB = 0, frameNo = 0;
  const KEYS = ["px", "py", "pz", "tx", "ty", "tz", "route", "focus", "shift"];
  // adaptive resolution: drop pixel density on slow devices, restore it when there is headroom
  const DPR_MAX = Math.min(devicePixelRatio, small ? 1.5 : 1.75);
  let firstFrame = true;
  let dpr = DPR_MAX, ft = 16, lastTune = 0, refresh = 16.7, rmin = 99, rn = 0, moveScale = 1, lastMove = 0, applied = DPR_MAX;
  let lastDraw = 0;
  function frame() {
    if (!running) return;
    if (phone && performance.now() - lastDraw < 31) { requestAnimationFrame(frame); return; }   // a steady 30 fps on phones
    lastDraw = performance.now();
    const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
    const t = clock.getElapsedTime();
    ft = ft * .92 + dt * 1000 * .08;
    // learn the screen's refresh rate (60, 90, 120, 144 Hz) from the shortest frame gaps
    if (rn < 240) { rn++; rmin = Math.min(rmin, dt * 1000); if (rn === 240) refresh = Math.max(6, Math.min(17, rmin * 1.02)); }
    if (!phone && now - lastTune > 1000) {
      lastTune = now;
      // keep each frame inside the screen's budget: lower the density when frames run long, raise it with headroom
      const slow = ft > Math.max(refresh * 1.3, 9), fast = ft < refresh * 1.06;
      const next = slow ? Math.max(1, dpr - .25) : fast ? Math.min(DPR_MAX, dpr + .25) : dpr;
      if (next !== dpr) dpr = next;
    }
    // while the camera travels, draw a little lighter (motion hides it); full sharpness once it settles
    if (Math.abs(cam.px - view.px) + Math.abs(cam.py - view.py) + Math.abs(cam.pz - view.pz) > 1.5 || intro.k > .01) lastMove = now;
    moveScale = !phone && now - lastMove < 180 && dpr > 1.05 ? .8 : 1;
    const want = Math.max(1, Math.round(dpr * moveScale * 100) / 100);
    if (!phone && Math.abs(want - applied) > .01) { applied = want; renderer.setPixelRatio(want); renderer.setSize(innerWidth, innerHeight); }
    pickCam(); applyIntro();
    const k = reduce ? 1 : 1 - Math.exp(-dt * 4.2);
    for (const key of KEYS) view[key] += (cam[key] - view[key]) * k;
    camera.position.set(view.px, view.py, view.pz);
    camera.lookAt(look.set(view.tx, view.ty, view.tz));
    // on wide screens, move the subject to the right of the journey card
    let ox = 0, oy = 0;
    if (view.shift > .01 && jcard) {
      if (!(frameNo++ % 15)) { cardR = jcard.getBoundingClientRect(); headB = shead ? shead.getBoundingClientRect().bottom : 0; }
      const fw = VW, fh = VH;
      const freeR = fw - cardR.right, freeTop = cardR.top - headB;
      if (freeR >= 280) ox = -(((cardR.right + fw) / 2) - fw / 2);                 // centre in the space right of the card
      else if (freeTop >= 200) oy = (fh / 2) - ((headB + cardR.top) / 2);          // or in the space above it (phones)
      ox *= view.shift; oy *= view.shift;
    }
    if (Math.abs(ox) + Math.abs(oy) > .5) camera.setViewOffset(VW, VH, ox, oy, VW, VH); else camera.clearViewOffset();
    seaMat.uniforms.uTime.value = reduce ? 0 : t;
    // floating clouds drift; they fade out when the camera is close to their height so they never block the view
    for (const sp of lowClouds) {
      sp.position.x += sp.userData.v * dt; if (sp.position.x > 2800) sp.position.x -= 5600;
    }
    puffMat.opacity = .88 * Math.min(1, Math.max(0, (view.py - 900) / 500));
    // ships sail their lanes, ease to a stop, turn and head back
    for (const s of shipObjs) {
      const ph = (t * s.v / s.L) * Math.PI + s.ph, d = s.L * (1 - Math.cos(ph)) / 2, sn = Math.sin(ph);
      const w = Math.min(1, Math.max(0, (sn + .2) / .4));
      s.g.position.set(s.x + Math.cos(s.a) * d, .9, s.z + Math.sin(s.a) * d);
      s.g.rotation.y = -s.a + Math.PI * (1 - w);
      s.g.userData.wake.material.opacity = .2 * Math.abs(sn);
    }
    // helicopter
    const hp = t - HELI_START, hk = hp > 0 ? (hp % HELI_PERIOD) / HELI_DUR : 2;
    heli.visible = hk >= 0 && hk <= 1 && !reduce;
    if (heli.visible) {
      heliPath.getPointAt(hk, heli.position); heliPath.getTangentAt(hk, tan);
      heli.rotation.set(0, Math.atan2(-tan.z, tan.x), 0); heli.rotateZ(-.12); heli.rotateX(Math.sin(t * .8) * .03);
      heli.userData.rotor.rotation.y = t * 28; heli.userData.tail.rotation.z = t * 40;
      heli.userData.beacon.visible = (t * 1.4) % 1 < .12;
    }
    const flight = Math.min(1, Math.max(0, (view.py - CLOUD_LO) / (CLOUD_HI - CLOUD_LO)));
    drawClouds(flight, t);
    // at the end of the page, thin the page's ivory veil so the clouds are seen gathering
    if (mapVeil && !document.documentElement.classList.contains("hero-on")) {
      const vo = flight > .01 ? (1 - flight * .8).toFixed(3) : "";
      if (mapVeil.style.opacity !== vo) mapVeil.style.opacity = vo;
    } else if (mapVeil && mapVeil.style.opacity) mapVeil.style.opacity = "";
    if (cloudVeil) {
      const o = flight * flight * .55;
      if (Math.abs(o - (cloudVeil._o || 0)) > .005) { cloudVeil.style.opacity = o.toFixed(3); cloudVeil._o = o; }
    }
    routeGeo.setDrawRange(0, Math.floor(routeCount * Math.min(1, view.route) / 6) * 6);
    // traffic along Atal Setu
    for (let i = 0; i < CARS; i++) {
      const fwdDir = i % 2 ? 1 : -1;
      const u = ((i / CARS) + t * .01 * fwdDir + 10) % 1;
      const p = atalCurve.getPointAt(u); atalCurve.getTangentAt(u, tan);
      const off = fwdDir * 1.9;
      placeCar(i, p.x - tan.z * off, 14.05, p.z + tan.x * off, Math.atan2(-tan.z, tan.x) + (fwdDir < 0 ? Math.PI : 0));
    }
    for (let i = 0; i < NCAR; i++) {
      const c = carsC[i], [x, z, hd] = posOn(c, c.s + c.v * t);
      placeCar(CARS + i, x, 2.55, z, hd);
    }
    if (NV) { carMesh.instanceMatrix.needsUpdate = true; lampMesh.instanceMatrix.needsUpdate = true; }
    // pin pulse and gentle bob
    head.position.y = 46 + (reduce ? 0 : Math.sin(t * 2) * 2);
    rings.forEach((r, i) => { const k = reduce ? .3 : ((t * .45 + i / 3) % 1); r.scale.setScalar(1 + k * 4); r.material.opacity = (1 - k) * .7; });
    // aircraft: descend along the approach, roll out, repeat
    const c = reduce ? .7 : (t % 22) / 22;
    if (c < .75) { plane.position.lerpVectors(approachStart, rA6, c / .75); }
    else { plane.position.lerpVectors(rA6, rB6, (c - .75) / .25 * .8); }
    plane.lookAt(fwd.copy(plane.position).add(dir)); plane.rotateY(-Math.PI / 2); plane.rotateZ(c < .75 ? .06 : 0);
    // a second aircraft takes off, half a cycle later
    const c2 = reduce ? .2 : ((t + 11) % 22) / 22;
    if (c2 < .35) plane2.position.lerpVectors(rA6, rB6, (c2 / .35) * .7);
    else { plane2.position.copy(rA6).lerp(rB6, .7).addScaledVector(dir, (c2 - .35) * 2600); plane2.position.y = 6 + Math.pow((c2 - .35) / .65, 1.3) * 420; }
    plane2.lookAt(fwd.copy(plane2.position).add(dir)); plane2.rotateY(-Math.PI / 2); plane2.rotateZ(c2 < .35 ? 0 : .16);
    const blink = (t * 1.1) % 1 < .07;
    plane.userData.strobes.forEach((m) => (m.visible = blink)); plane2.userData.strobes.forEach((m) => (m.visible = !blink && (t * 1.1 + .5) % 1 < .07));
    // fog follows altitude so far land fades into the page colour
    scene.fog.near = view.py * 2.2 + 900; scene.fog.far = view.py * 7 + 6000;   // light haze only far away
    seaMat.uniforms.uFogNear.value = scene.fog.near; seaMat.uniforms.uFogFar.value = scene.fog.far;
    // motion blur while the camera moves; sharp and free at rest
    if (!blur) blur = makeMotionBlur(renderer);
    blur.render(scene, camera, reduce ? 0 : blur.amount(camera, look, dt));
    if (firstFrame) { firstFrame = false; document.documentElement.classList.add("map3d-ready"); if (!small) setTimeout(sharpen, 600); }
    // labels
    const w = VW, h = VH;
    for (const l of labels) {
      tmp.copy(l.v).project(camera);
      const on = tmp.z < 1 && tmp.x > -1.1 && tmp.x < 1.1 && tmp.y > -1.1 && tmp.y < 1.1;
      const dist = camera.position.distanceTo(l.v);
      let op = on ? Math.max(0, Math.min(1, 1.6 - dist / 2600)) : 0;
      if (l.k === "office") op = on ? view.focus : 0;
      if (l.k === "home") op *= 1 - view.focus;          // the office tag takes over close up
      op *= 1 - Math.min(1, flight * 1.6);
      const os = op.toFixed(2); if (l.os !== os) { l.el.style.opacity = os; l.os = os; }
      if (op > 0) {
        let sx = (tmp.x + 1) / 2 * w;
        if (l.k === "office") { const hw = (l.hw ||= l.el.offsetWidth / 2) + 10; sx = Math.min(Math.max(sx, hw), w - hw); }  // keep the office tag on screen
        l.el.style.transform = `translate3d(calc(${sx.toFixed(1)}px - 50%),calc(${((1 - tmp.y) / 2 * h).toFixed(1)}px - 50%),0)`;
      }
    }
    if (!reduce || t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  addEventListener("resize", () => {
    if (!stableSize()) return;
    camera.aspect = VW / VH; camera.updateProjectionMatrix();
    renderer.setSize(VW, VH);
    if (phone) box.style.height = VH + "px";
    if (reduce) requestAnimationFrame(frame);
  });
  document.addEventListener("visibilitychange", () => {
    const was = running; running = !document.hidden; if (running && !was) requestAnimationFrame(frame);
  });
  renderer.shadowMap.needsUpdate = true;
  window.dispatchEvent(new Event("map3d:ready"));
}

start().catch((e) => { console.error(e); fail(); });
