/* Phones: a live 3D map of Navi Mumbai built for phones.
   Everything is real geometry (no painted textures), so coasts, roads and buildings stay sharp at the
   phone's full resolution: an architectural-model look in ivory, stone and soft greens, with faceted
   trees, the Atal Setu on its piers, the airport runway, moving traffic and the office pin.
   Cheap to draw: simple lighting, no shadow maps, buildings and trees as two instanced meshes.
   If the phone can't keep up, it hands over to the pre-rendered flight (flight.js). */
import * as THREE from "three";
import { makeMotionBlur } from "./mblur.js";

const root = document.documentElement;
const box = document.getElementById("mapbg");
let blur = null;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

function handOver() {
  // fall back to the pre-rendered flight, then to the picture design
  root.classList.remove("pmap");
  window.pmapPending = false;
  if (box) box.innerHTML = "";
  const s = document.createElement("script"); s.src = "flight.js"; s.async = true; document.head.appendChild(s);
}

const ease = {
  lin: (t) => t,
  q: (t) => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),          // power1.inOut
  c: (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),      // power2.inOut
  in3: (t) => t * t * t,                                                    // power2.in
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (t, a, b, e) => (e || ease.lin)(clamp01((t - a) / (b - a)));

async function start() {
  if (!box) return handOver();
  window.pmapPending = true;
  const pData = fetch("assets/map3d.json").then((r) => r.json());
  const pBld = fetch("assets/bldg-m.bin").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  const pTrees = fetch("assets/trees-m.bin").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);

  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" }); }
  catch (e) { return handOver(); }
  // two resolutions: a light one while the camera moves (motion hides it), full sharpness at rest
  const DPR_HI = Math.min(devicePixelRatio || 1, 1.75);
  let DPR_MOVE = Math.min(devicePixelRatio || 1, 1), DPR = DPR_HI;
  renderer.setPixelRatio(DPR);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const cv = renderer.domElement; cv.className = "fl";
  box.innerHTML = ""; box.appendChild(cv);

  // a stable size: the large viewport height, so the address bar sliding never resizes the canvas
  const lvh = () => { const p = document.createElement("div"); p.style.cssText = "position:fixed;top:0;width:0;height:100lvh;visibility:hidden"; document.body.appendChild(p); const h = p.offsetHeight; p.remove(); return Math.max(h || 0, innerHeight); };
  let VW = innerWidth, VH = lvh();
  renderer.setSize(VW, VH, false);

  const data = await pData;
  const [[minX, minZ], [maxX, maxZ]] = data.bounds;
  const CANVAS = new THREE.Color("#F4F0E7");
  const scene = new THREE.Scene();
  scene.background = CANVAS;
  scene.fog = new THREE.Fog(CANVAS, 2000, 6000);
  const camera = new THREE.PerspectiveCamera(38, VW / VH, 5, 16000);

  scene.add(new THREE.HemisphereLight("#FFFFFF", "#C9C2B0", 1.35));
  const sun = new THREE.DirectionalLight("#FFF3DE", 1.7); sun.position.set(-900, 1400, 700); scene.add(sun);
  const fill = new THREE.DirectionalLight("#DCE8F2", .45); fill.position.set(800, 600, -900); scene.add(fill);

  const L = (c) => new THREE.MeshLambertMaterial({ color: c });
  const B = (c, o = {}) => new THREE.MeshBasicMaterial({ color: c, ...o });
  const DS = THREE.DoubleSide;
  const toShape = (rings) => {
    const s = new THREE.Shape(rings[0].map(([x, z]) => new THREE.Vector2(x, -z)));
    rings.slice(1).forEach((h) => s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z)))));
    return s;
  };
  const flatGeo = (polys, y) => {
    const g = new THREE.ShapeGeometry(polys.map(toShape));
    g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g;
  };
  const ribbon = (pts, w, y, pos, idx) => {
    const base = pos.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const [x, z] = pts[i];
      pos.push(x - dz * w / 2, y, z + dx * w / 2, x + dz * w / 2, y, z - dx * w / 2);
      if (i) { const k = base + i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
  };
  const ribbons = (lines, w, y) => {
    const pos = [], idx = [];
    lines.forEach((l) => { if (l.length > 1) ribbon(l, w, y, pos, idx); });
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  // split big instanced sets into map tiles, so the parts off screen are skipped entirely
  const TILE = 600;
  const tiled = (geo, mat, n, place, xzOf) => {
    const groups = new Map();
    for (let i = 0; i < n; i++) { const [x, z] = xzOf(i); if (x === null) continue; const k = Math.floor(x / TILE) * 1000 + Math.floor(z / TILE); let a = groups.get(k); if (!a) groups.set(k, (a = [])); a.push(i); }
    for (const ids of groups.values()) {
      const im = new THREE.InstancedMesh(geo, mat, ids.length);
      ids.forEach((id, j) => place(im, j, id));
      im.computeBoundingSphere(); scene.add(im);
    }
  };

  /* ---------- sea, land, inland water ---------- */
  // sea: deeper offshore, lighter over the shallows, gentle ripples, sky reflection and a sun glint
  const sdist = await new THREE.TextureLoader().loadAsync("assets/sea-dist-m.webp").catch(() => null);
  const TX = data.tex ? data.tex.size[0] : maxX - minX, TZ = data.tex ? data.tex.size[1] : maxZ - minZ;
  const SUN = new THREE.Vector3(-900, 1400, 700).normalize();
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDist: { value: sdist }, uHas: { value: sdist ? 1 : 0 }, uMin: { value: new THREE.Vector2(minX, minZ) }, uSize: { value: new THREE.Vector2(TX, TZ) },
      uSun: { value: SUN }, uFog: { value: CANVAS }, uFogNear: { value: 2000 }, uFogFar: { value: 6000 } },
    vertexShader: "varying vec3 vW; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }",
    fragmentShader: `uniform float uTime, uHas, uFogNear, uFogFar; uniform sampler2D uDist; uniform vec2 uMin, uSize; uniform vec3 uSun, uFog;
      varying vec3 vW; varying float vD;
      void main(){
        vec2 uv = (vW.xz - uMin) / uSize; float sd = 1.;
        if (uHas > .5 && uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) sd = texture2D(uDist, vec2(uv.x, 1. - uv.y)).r;
        vec2 p = vW.xz; float t = uTime;
        // two crossing swells and a finer chop; calmer with distance so it never shimmers
        float a = 1. - smoothstep(600., 4000., vD);
        vec2 g = vec2(cos(p.x * .021 + p.y * .013 + t * .7) * .021, cos(p.x * .013 - p.y * .021 + t * .55) * .021)
               + vec2(cos(p.x * .061 + t * 1.3) * .061, cos(p.y * .057 - t * 1.1) * .057) * .35;
        vec3 N = normalize(vec3(-g.x * 9. * a, 1., -g.y * 9. * a));
        vec3 V = normalize(cameraPosition - vW), Rf = reflect(-V, N);
        vec3 shallowC = vec3(.62, .78, .79), deepC = vec3(.33, .52, .62);
        vec3 body = mix(shallowC, deepC, smoothstep(.04, .7, sd));
        vec3 sky = mix(vec3(.93, .94, .92), vec3(.70, .81, .89), smoothstep(0., .5, Rf.y));
        float fres = .02 + .98 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 c = mix(body, sky, fres * .75);
        float sr = max(dot(Rf, uSun), 0.);
        c += vec3(1., .96, .86) * (pow(sr, 200.) * 1.8 + pow(sr, 28.) * .12);
        c = mix(c, vec3(.96, .97, .96), (1. - smoothstep(0., .035, sd)) * .55);   // a thin line of surf at the shore
        gl_FragColor = vec4(mix(c, uFog, smoothstep(uFogNear, uFogFar, vD)), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.y = 1.2; scene.add(sea);
  const landGeo = new THREE.ExtrudeGeometry(data.land.map(toShape), { depth: 2.2, bevelEnabled: false, curveSegments: 1 });
  landGeo.rotateX(-Math.PI / 2);
  scene.add(new THREE.Mesh(landGeo, [L("#E9E4D7"), L("#B9AF98")]));
  scene.add(new THREE.Mesh(flatGeo(data.water, 2.26), L("#8DB3BE")));
  // coastline: a fine dark edge, like an engraved model
  {
    const segs = [];
    const edge = (r) => { for (let i = 1; i < r.length; i++) segs.push(r[i - 1][0], 2.3, r[i - 1][1], r[i][0], 2.3, r[i][1]); };
    data.land.forEach((p) => p.forEach(edge)); data.water.forEach((p) => p.forEach(edge));
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(segs, 3));
    scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#6F8A8E", transparent: true, opacity: .55 })));
  }
  await tick();

  /* ---------- roads ---------- */
  const roadStyle = { motorway: [7, "#FFFFFF", "#C8AE84"], trunk: [5, "#FFFFFF", "#CDBFA6"], primary: [3.4, "#FFFDF8", "#D6CCBA"], secondary: [2.2, "#FFFDF8", null] };
  Object.entries(roadStyle).forEach(([k, [w, c, edge]], i) => {
    const lines = data.roads[k]; if (!lines || !lines.length) return;
    if (edge) scene.add(new THREE.Mesh(ribbons(lines, w + 2, 2.4 + i * .02), B(edge, { side: DS })));
    scene.add(new THREE.Mesh(ribbons(lines, w, 2.48 + i * .02), B(c, { side: DS })));
  });
  if (data.lroads) scene.add(new THREE.Mesh(ribbons(data.lroads, 1.5, 2.36), B("#FBF8F0", { side: DS })));
  data.runway.forEach((l) => {
    scene.add(new THREE.Mesh(ribbons([l], 15, 2.6), B("#CFC8BA", { side: DS })));
    scene.add(new THREE.Mesh(ribbons([l], 9.5, 2.66), B("#55514D", { side: DS })));
    scene.add(new THREE.Mesh(ribbons([l], .6, 2.72), B("#FFFFFF", { side: DS })));
  });
  await tick();

  /* ---------- Atal Setu: a raised deck on piers ---------- */
  {
    const main = data.atal.slice().sort((a, b) => b.length - a.length);
    scene.add(new THREE.Mesh(ribbons(main, 9, 14), new THREE.MeshLambertMaterial({ color: "#EFE7D4", side: DS })));
    scene.add(new THREE.Mesh(ribbons(main, 9.6, 13.2), B("#B39B72", { side: DS })));
    scene.add(new THREE.Mesh(ribbons(main, 1.2, 14.3), B("#B89668", { side: DS })));
    const curve = new THREE.CatmullRomCurve3(main[0].map(([x, z]) => new THREE.Vector3(x, 7, z)));
    const N = 120, piers = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.3, 1.7, 14, 8), L("#C7B48E"), N), m = new THREE.Matrix4();
    for (let i = 0; i < N; i++) { const p = curve.getPointAt((i + .5) / N); m.makeTranslation(p.x, 7, p.z); piers.setMatrixAt(i, m); }
    scene.add(piers);
  }

  /* ---------- buildings and trees ---------- */
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v3 = new THREE.Vector3(), sc = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const bbuf = await pBld;
  if (bbuf) {
    const n = new DataView(bbuf).getUint32(0, true), xz = new Int16Array(bbuf, 4, n * 2), u8 = new Uint8Array(bbuf, 4 + n * 4, n * 4);
    const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, .5, 0);
    // shade the box: roofs bright, walls darker towards the street (a soft contact shadow)
    const bp = bg.attributes.position, bn = bg.attributes.normal, bc = new Float32Array(bp.count * 3);
    for (let i = 0; i < bp.count; i++) { const k = bn.getY(i) > .5 ? 1.02 : bp.getY(i) > .5 ? .97 : .68; bc.set([k, k, k], i * 3); }
    bg.setAttribute("color", new THREE.BufferAttribute(bc, 3));
    // real façades: off-white paint, warm stone, grey concrete; glass on some towers
    const pal = ["#F1EEE8", "#E8E3DA", "#DED8CD", "#EFEBE3", "#D6CDBE", "#E2D6C6", "#D2D0CB", "#E6DFD4", "#D9C2A8", "#CED5D8"].map((c) => new THREE.Color(c));
    const glass = ["#8EA3B1", "#9DB0BC", "#AEBDC6", "#8397A6"].map((c) => new THREE.Color(c));
    const bmat = new THREE.MeshLambertMaterial({ vertexColors: true });
    // window rows on every side; they fade out with distance so they never flicker
    bmat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBP; varying vec3 vBN;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBP = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz; vBN = mat3(modelMatrix * instanceMatrix) * normal;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vBP; varying vec3 vBN;")
        .replace("#include <color_fragment>", `#include <color_fragment>
        float side = 1. - step(.5, abs(normalize(vBN).y));
        float yy = (vBP.y - 2.2) * 3.2, hx = (vBP.x + vBP.z) * 2.4;
        float row = smoothstep(.45, .55, fract(yy)) * (1. - smoothstep(.88, .97, fract(yy)));
        float col = smoothstep(.1, .2, fract(hx)) * (1. - smoothstep(.8, .9, fract(hx)));
        float fade = 1. - smoothstep(.22, .6, max(fwidth(yy), fwidth(hx)));
        float win = row * col * side * step(.45, vBP.y - 2.2);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.36, .43, .50), win * .55 * fade + side * step(.45, vBP.y - 2.2) * .07 * (1. - fade));`);
    };
    const B6 = [];
    for (let i = 0; i < n; i++) B6.push([xz[i * 2] / 4, xz[i * 2 + 1] / 4, u8[i * 4] / 10, u8[i * 4 + 1] / 10, u8[i * 4 + 2] / 10 * 1.08, u8[i * 4 + 3] / 255 * Math.PI]);
    const tint = new THREE.Color();
    tiled(bg, bmat, n, (im, j, i) => {
      const [x, z, w, d, h, r] = B6[i];
      q.setFromAxisAngle(up, r); m4.compose(v3.set(x, 2.2, z), q, sc.set(w, h, d)); im.setMatrixAt(j, m4);
      const k = Math.abs(Math.round(x * 7 + z * 13)), g = h > 8.5 && k % 3 === 0;
      im.setColorAt(j, tint.copy((g ? glass : pal)[k % (g ? glass.length : pal.length)]).multiplyScalar(.96 + (k % 9) / 100));
    }, (i) => B6[i]);
    // towers: a lift room and water tank on the roof
    const ub = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
    const towers = B6.filter((b) => b[4] > 4.5);
    tiled(ub, L("#C8C4BC"), towers.length, (im, j, i) => {
      const [x, z, w, d, h, r] = towers[i]; q.setFromAxisAngle(up, r); m4.compose(v3.set(x + .2, 2.2 + h, z), q, sc.set(w * .38, .55, d * .32)); im.setMatrixAt(j, m4);
    }, (i) => towers[i]);
    // soft shadows on the ground, cast away from the sun
    const sdir = Math.atan2(-700, 900), sl = Math.hypot(900, 700) / 1400;
    const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2); sg.translate(.5, 0, 0);
    tiled(sg, B("#CFC8B8"), n, (im, j, i) => {
      const [x, z, w, d, h] = B6[i]; const len = h * sl + Math.max(w, d) * .5;
      q.setFromAxisAngle(up, -sdir); m4.compose(v3.set(x, 2.215, z), q, sc.set(len, 1, Math.max(w, d) * .9)); im.setMatrixAt(j, m4);
    }, (i) => B6[i]);
  }
  await tick();
  const tbuf = await pTrees;
  if (tbuf) {
    const n = new DataView(tbuf).getUint32(0, true), xz = new Int16Array(tbuf, 4, n * 2), u8 = new Uint8Array(tbuf, 4 + n * 4, n * 2);
    const tg = new THREE.IcosahedronGeometry(1, 0);   // 20 triangles a tree
    { const p = tg.attributes.position, nn = tg.attributes.normal; for (let i = 0; i < p.count; i++) { v3.fromBufferAttribute(p, i).normalize(); nn.setXYZ(i, v3.x, v3.y, v3.z); } }   // rounded crowns
    const cols = [["#66804A", "#728C52", "#5B7543"], ["#4E6A3E", "#587445"], ["#738F52", "#7E995A"], ["#44603A", "#4E6B3F", "#587446"]].map((a) => a.map((c) => new THREE.Color(c)));
    const tmat = new THREE.MeshLambertMaterial(), TXZ = (i) => [xz[i * 2] / 4, xz[i * 2 + 1] / 4];
    tiled(tg, tmat, n, (im, j, i) => {
      const x = xz[i * 2] / 4, z = xz[i * 2 + 1] / 4, r = u8[i * 2] / 10 * .9, kind = u8[i * 2 + 1] & 3;
      q.setFromAxisAngle(up, x * .37 + z); m4.compose(v3.set(x, 2.2 + r * .62, z), q, sc.set(r, r * (kind === 1 ? .62 : .9), r));
      im.setMatrixAt(j, m4); im.setColorAt(j, cols[kind][i % cols[kind].length]);
    }, TXZ);

  }
  await tick();

  /* ---------- airport terminal ---------- */
  if (data.airport) {
    const [acx, acz] = data.airport.c, [ux, uz] = data.airport.u;
    const grp = new THREE.Group(); grp.position.set(acx, 2.2, acz); grp.rotation.y = Math.atan2(-uz, ux); scene.add(grp);
    const hall = new THREE.Mesh(new THREE.BoxGeometry(150, 3.2, 18), L("#9DB4C0")); hall.position.set(0, 1.6, -84); grp.add(hall);
    const roof = new THREE.CylinderGeometry(10, 10, 154, 24, 1, false, 0, Math.PI); roof.rotateZ(Math.PI / 2); roof.scale(1, .32, 1.1);
    const rm = new THREE.Mesh(roof, L("#FBFAF6")); rm.position.set(0, 3.2, -84); grp.add(rm);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(170, 40), B("#D9D4CA")); apron.rotation.x = -Math.PI / 2; apron.position.set(0, .45, -60); grp.add(apron);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 22, 12), L("#F2EFE8")); tower.position.set(95, 11, -70); grp.add(tower);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(4, 3.2, 3.5, 12), L("#6F8E9C")); cab.position.set(95, 23.5, -70); grp.add(cab);
  }

  /* ---------- route and office pin ---------- */
  const routeCurve = new THREE.CatmullRomCurve3(data.route.map(([x, z]) => new THREE.Vector3(x, 5, z)), false, "catmullrom", .2);
  const routeGeo = new THREE.TubeGeometry(routeCurve, 240, 2, 8, false);
  const route = new THREE.Mesh(routeGeo, new THREE.MeshBasicMaterial({ color: "#8A2F26" })); scene.add(route);
  const routeCount = routeGeo.index.count; routeGeo.setDrawRange(0, 0);
  const [px, pz] = data.pin;
  const pin = new THREE.Group(); pin.position.set(px, 3, pz); scene.add(pin);
  const pinMat = new THREE.MeshLambertMaterial({ color: "#8A2F26", emissive: "#3d0f0b" });
  const head = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 20), pinMat); head.position.y = 46; pin.add(head);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(8.2, 38, 32, 1, true), pinMat); cone.rotation.x = Math.PI; cone.position.y = 23; pin.add(cone);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(3.4, 16, 12), B("#F6F1E6")); dot.position.y = 46; pin.add(dot);
  const rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(new THREE.RingGeometry(10, 12.5, 48), B("#8A2F26", { transparent: true, depthTest: false, side: DS })); r.rotation.x = -Math.PI / 2; r.renderOrder = 6; pin.add(r); return r; });

  /* ---------- traffic on the main roads ---------- */
  const tracks = [];
  ["motorway", "trunk"].forEach((k) => (data.roads[k] || []).forEach((l) => {
    if (l.length < 2) return; let len = 0; const cum = [0];
    for (let i = 1; i < l.length; i++) { len += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); cum.push(len); }
    if (len > 120) tracks.push({ l, cum, len });
  }));
  const NC = Math.min(110, tracks.length * 3);
  const carGeo = new THREE.BoxGeometry(2.2, 1, 1); carGeo.translate(0, .5, 0);
  const cars = new THREE.InstancedMesh(carGeo, new THREE.MeshLambertMaterial(), Math.max(1, NC));
  const carCols = ["#FFFFFF", "#F2F2F0", "#C6CBCF", "#2B2C30", "#9E2B25", "#2F4F7A", "#E7C33F"].map((c) => new THREE.Color(c));
  const carState = [];
  for (let i = 0; i < NC; i++) { const t = tracks[i % tracks.length]; carState.push({ t, s: Math.random() * t.len, v: (14 + Math.random() * 10) * (i % 2 ? 1 : -1), off: i % 2 ? 1.6 : -1.6 }); cars.setColorAt(i, carCols[i % carCols.length]); }
  cars.frustumCulled = false; if (NC) scene.add(cars);
  const placeCars = (dt) => {
    for (let i = 0; i < NC; i++) {
      const c = carState[i], { l, cum, len } = c.t;
      c.s = (c.s + c.v * dt + len) % len;
      let j = 1; while (j < cum.length - 1 && cum[j] < c.s) j++;
      const a = l[j - 1], b = l[j], f = (c.s - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1);
      const dx = b[0] - a[0], dz = b[1] - a[1], ll = Math.hypot(dx, dz) || 1, nx = -dz / ll, nz = dx / ll;
      q.setFromAxisAngle(up, Math.atan2(-dz, dx) + (c.v < 0 ? Math.PI : 0));
      m4.compose(v3.set(a[0] + dx * f + nx * c.off, 2.6, a[1] + dz * f + nz * c.off), q, sc.set(1, 1, 1));
      cars.setMatrixAt(i, m4);
    }
    cars.instanceMatrix.needsUpdate = true;
  };

  /* ---------- place names ---------- */
  const labelLayer = document.createElement("div"); labelLayer.className = "map-labels"; box.appendChild(labelLayer);
  const labels = data.labels.filter((l) => l.k === "city" || l.k === "home" || l.k === "town").map((l) => {
    const el = document.createElement("span"); el.className = "mlab " + (l.k === "town" ? "city" : l.k); el.textContent = l.t; labelLayer.appendChild(el);
    return { el, v: new THREE.Vector3(l.p[0], 20, l.p[1]), k: l.k, os: "" };
  });
  const office = document.createElement("span"); office.className = "mlab office"; office.textContent = "Regency Properties"; labelLayer.appendChild(office);
  labels.push({ el: office, v: new THREE.Vector3(px, 74, pz), k: "office", os: "" });
  const tmp = new THREE.Vector3();

  /* ---------- clouds the camera passes through at the start and the end ---------- */
  const fly = document.createElement("canvas"); fly.className = "cloud-fly"; box.appendChild(fly);
  const fctx = fly.getContext("2d");
  const puffImg = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d");
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * 60, x = 128 + Math.cos(a) * d * 1.4, y = 135 + Math.sin(a) * d * .7, r = 35 + Math.random() * 45;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(.55, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    }
    return c;
  })();
  const puffs = Array.from({ length: 22 }, () => ({ x: (Math.random() - .5) * 2.6, y: (Math.random() - .5) * 1.7, d: .12 + Math.random() * .95, s: .35 + Math.random() * .5 })).sort((a, b) => b.d - a.d);
  let flyShown = false;
  const drawClouds = (fl, t) => {
    const W = VW, H = VH;
    if (fly.width !== W || fly.height !== H) { fly.width = W; fly.height = H; }
    if (fl <= .001) { if (flyShown) { fctx.clearRect(0, 0, W, H); flyShown = false; } return; }
    flyShown = true; fctx.clearRect(0, 0, W, H);
    const s = Math.max(W, H);
    for (const p of puffs) {
      const z = p.d - (1 - fl) * 1.08; if (z <= .03) continue;
      const size = p.s / z * s * .55, x = W / 2 + (p.x + Math.sin(t * .05 + p.d * 9) * .03) / z * W * .32, y = H / 2 + p.y / z * H * .32;
      fctx.globalAlpha = Math.min(1, z / .14) * Math.min(1, (1.3 - z) * 1.6) * .92;
      fctx.drawImage(puffImg, x - size / 2, y - size * .35, size, size * .7);
    }
    fctx.globalAlpha = 1;
  };
  const cloudVeil = document.querySelector(".cloud-veil"), mapVeil = document.querySelector(".map-veil");
  let veilC = "", veilM = "", heroOn = root.classList.contains("hero-on");
  new MutationObserver(() => { heroOn = root.classList.contains("hero-on"); }).observe(root, { attributes: true, attributeFilter: ["class"] });

  /* ---------- camera: the same journey as on desktop ---------- */
  const K = {
    overview: [[700, 1900, 1900], [-250, 0, -450]],
    harbour: [[-1750, 520, 420], [-500, 0, -260]],
    bridge: [[-620, 240, 160], [40, 0, -120]],
    airport: [[60, 330, 520], [120, 0, -200]],
    office: [[px + 240, 270, pz + 430], [px - 10, 14, pz - 30]],
    orbit: [[760, 520, 260], [80, 0, -220]],
    top: [[60, 2600, 700], [0, 0, -350]],
    sky: [[300, 3500, 1500], [-150, 0, -350]],
  };
  const KEYS = ["px", "py", "pz", "tx", "ty", "tz"];
  const st = (k) => { const [[a, b, c], [d, e, f]] = K[k]; return { px: a, py: b, pz: c, tx: d, ty: e, tz: f }; };
  const mix = (A, Bk, t, out) => { for (const k of KEYS) out[k] = A[k] + (Bk[k] - A[k]) * t; return out; };
  const S = Object.fromEntries(Object.keys(K).map((k) => [k, st(k)]));
  const tmpA = {}, tmpB = {};
  function camAt(seg, p, out) {
    out.route = 0; out.focus = 0; out.shift = 0;
    if (seg === "a") { mix(S.overview, S.harbour, p, out); return out; }
    if (seg === "b") {
      const t = p * 3.8;
      mix(S.harbour, S.bridge, seg2(t, 0, 1, ease.q), tmpA);
      mix(tmpA, S.airport, seg2(t, 1, 2, ease.q), tmpB);
      mix(tmpB, S.office, seg2(t, 2, 3.2, ease.c), out);
      out.shift = seg2(t, 0, 1, ease.q); out.route = seg2(t, .4, 2); out.focus = seg2(t, 2, 3.2, ease.c);
      return out;
    }
    const t = p * 1.5;   // c
    mix(S.office, S.orbit, seg2(t, 0, .5, ease.q), tmpA);
    mix(tmpA, S.top, seg2(t, .5, 1, ease.q), tmpB);
    mix(tmpB, S.sky, seg2(t, 1, 1.5, ease.in3), out);
    out.route = 1; out.shift = 1 - seg2(t, 0, .5, ease.q); out.focus = 1 - seg2(t, .5, 1, ease.q);
    return out;
  }
  function seg2(t, a, b, e) { return seg(t, a, b, e); }

  const journey = document.getElementById("journey");
  let jTop = 0, jH = 0, docH = 0;
  const measure = () => { docH = root.scrollHeight; if (journey) { const r = journey.getBoundingClientRect(); jTop = r.top + scrollY; jH = r.height; } };
  measure(); addEventListener("load", measure); setInterval(measure, 2500);
  const goal = {};
  function target() {
    const y = scrollY, vh = innerHeight;
    if (!journey) return camAt("a", clamp01(y / Math.max(1, docH - vh)), goal);
    if (y < jTop) return camAt("a", clamp01(y / Math.max(1, jTop)), goal);
    const jEnd = jTop + jH - vh;
    if (y < jEnd) return camAt("b", clamp01((y - jTop) / Math.max(1, jEnd - jTop)), goal);
    return camAt("c", clamp01((y - jEnd) / Math.max(1, docH - vh - jEnd)), goal);
  }

  const view = { ...target() };
  let introT = scrollY < 40 ? 0 : -1;
  const INTRO = 4.2;

  /* ---------- sizing ---------- */
  const resize = () => {
    const w = innerWidth, h = lvh();
    if (w === VW && Math.abs(h - VH) < 120) return;            // ignore the address bar sliding
    VW = w; VH = h; renderer.setSize(VW, VH, false); camera.aspect = VW / VH; camera.updateProjectionMatrix();
  };
  addEventListener("resize", resize); addEventListener("orientationchange", () => setTimeout(resize, 300));

  /* ---------- frame ---------- */
  const look = new THREE.Vector3();
  let last = performance.now(), t0 = last, frames = 0, slowSum = 0, checked = location.hash === "#nowatch", ready = false;
  let skip = false, slowAvg = 16, lastMove = 0;
  function frame(now) {
    if (stop) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(.1, (now - last) / 1000);
    // when the camera is still, only the traffic moves: draw every other frame to keep the phone cool
    const g0 = target(), still = Math.abs(g0.px - view.px) + Math.abs(g0.py - view.py) + Math.abs(g0.pz - view.pz) < .3 && introT < 0;
    if (!still) lastMove = now;
    const want = now - lastMove > 160 ? DPR_HI : DPR_MOVE;
    if (Math.abs(want - DPR) > .01) { DPR = want; renderer.setPixelRatio(DPR); renderer.setSize(VW, VH, false); }
    if (still && want === DPR_HI && (skip = !skip)) return;
    last = now;
    const t = (now - t0) / 1000;
    const g = g0;
    const k = 1 - Math.exp(-dt * 5);
    for (const key of ["px", "py", "pz", "tx", "ty", "tz", "route", "focus", "shift"]) view[key] += (g[key] - view[key]) * k;
    let P = view;
    if (introT >= 0) {
      introT += dt;
      const ik = 1 - ease.c(clamp01(introT / INTRO));
      P = mix(view, S.sky, ik, {}); P.route = view.route; P.focus = view.focus; P.shift = view.shift;
      if (introT >= INTRO) introT = -1;
    }
    camera.position.set(P.px, P.py, P.pz); look.set(P.tx, P.ty, P.tz); camera.lookAt(look);
    // keep the subject above the journey card
    const oy = VH * .16 * P.shift;
    if (oy > .5) camera.setViewOffset(VW, VH, 0, oy, VW, VH); else camera.clearViewOffset();
    // fog dissolves the edges of the map into the page colour
    const dist = camera.position.distanceTo(look);
    scene.fog.near = dist * 1.05; scene.fog.far = dist * 2.9;
    seaMat.uniforms.uFogNear.value = scene.fog.near; seaMat.uniforms.uFogFar.value = scene.fog.far; seaMat.uniforms.uTime.value = t;
    if (Math.abs(camera.far - dist * 3) > 50) { camera.far = dist * 3; camera.updateProjectionMatrix(); }   // nothing past the fog is drawn

    routeGeo.setDrawRange(0, Math.floor(routeCount * P.route / 3) * 3);
    route.visible = P.route > .01;
    pin.visible = P.focus > .01; pin.scale.setScalar(Math.max(.01, P.focus));
    rings.forEach((r, i) => { const s = ((t * .45 + i / 3) % 1); r.scale.setScalar(1 + s * 3.2); r.material.opacity = (1 - s) * .55; });
    if (NC) placeCars(dt);

    const flight = clamp01((P.py - 2000) / 1400);
    drawClouds(flight, t);
    const co = (flight * flight * .55).toFixed(3);
    if (cloudVeil && co !== veilC) { cloudVeil.style.opacity = co; veilC = co; }
    const mo = !heroOn && flight > .01 ? (1 - flight * .8).toFixed(3) : "";
    if (mapVeil && mo !== veilM) { mapVeil.style.opacity = mo; veilM = mo; }

    // motion blur while the camera moves; sharp and free at rest
    if (!blur) blur = makeMotionBlur(renderer);
    blur.render(scene, camera, reduce ? 0 : blur.amount(camera, look, dt));

    // place names
    for (const l of labels) {
      tmp.copy(l.v).project(camera);
      const on = tmp.z < 1 && tmp.x > -1.1 && tmp.x < 1.1 && tmp.y > -1.1 && tmp.y < 1.1;
      let op = on ? clamp01(1.6 - camera.position.distanceTo(l.v) / 2600) : 0;
      if (l.k === "office") op = on ? P.focus : 0;
      if (l.k === "home") op *= 1 - P.focus;
      if (l.k === "town") op *= .85;
      op *= 1 - Math.min(1, flight * 1.6);
      const os = op.toFixed(2);
      if (os !== l.os) { l.el.style.opacity = os; l.os = os; }
      if (op > 0) l.el.style.transform = `translate3d(calc(${((tmp.x + 1) / 2 * VW).toFixed(1)}px - 50%),calc(${((1 - tmp.y) / 2 * VH).toFixed(1)}px - 50%),0)`;
    }

    if (!ready) { ready = true; root.classList.add("map3d-ready", "flight-ready"); window.pmapPending = false; }

    // keep it smooth: if this phone struggles, lower the resolution, then hand over to the pre-rendered flight
    // keep it smooth: while moving, if frames take too long, lower the resolution step by step
    // while moving, if frames still take too long, lower the moving resolution quickly; on a phone that
    // can't keep up even then, hand over to the pre-rendered flight
    if (!still && t > .8 && !checked) {
      slowAvg += (dt * 1000 - slowAvg) * .15; frames++;
      if (frames > 18 && slowAvg > 22) {
        frames = 0;
        if (DPR_MOVE > .71) { DPR_MOVE = Math.max(.7, DPR_MOVE - .15); slowAvg = 16; }
        else if (slowAvg > 34) { stop = true; cancelAnimationFrame(raf); renderer.dispose(); return handOver(); }
      }
    }
  }
  let raf = 0, stop = false;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!raf && !stop) { last = performance.now(); raf = requestAnimationFrame(frame); }
  });
  cv.addEventListener("webglcontextlost", (e) => { e.preventDefault(); stop = true; handOver(); });

  // compile everything before the first frame so the arrival doesn't stutter
  camera.position.set(S.sky.px, S.sky.py, S.sky.pz); camera.lookAt(S.sky.tx, S.sky.ty, S.sky.tz);
  try { if (renderer.compileAsync) await renderer.compileAsync(scene, camera); } catch (e) {}
  last = performance.now(); t0 = last;
  raf = requestAnimationFrame(frame);
}

start().catch(() => handOver());
