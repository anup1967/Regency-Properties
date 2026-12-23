/* =====================================================================
   Regency Properties — 3D map of Ulwe and Navi Mumbai
   Built from OpenStreetMap data (assets/map3d.json, © OpenStreetMap contributors).
   three.js renders the land, sea, roads, Atal Setu and the airport;
   GSAP ScrollTrigger flies the camera as the visitor scrolls.
   If WebGL is unavailable, app.js falls back to the flat SVG map.
   ===================================================================== */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const box = document.getElementById("mapbg");
const gsap = window.gsap, ST = window.ScrollTrigger;

function fail() { document.documentElement.classList.remove("map3d"); window.loadSvgMap && window.loadSvgMap(); }

async function start() {
  if (!box) return;
  const test = document.createElement("canvas");
  if (!(test.getContext("webgl2") || test.getContext("webgl"))) return fail();
  let data;
  try { data = await (await fetch("assets/map3d.json")).json(); } catch (e) { return fail(); }

  document.documentElement.classList.add("map3d");
  box.innerHTML = "";
  const small = innerWidth < 760;

  /* ---------- renderer, scene, camera ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.75));  // tuned live in the render loop
  renderer.setSize(innerWidth, innerHeight);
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

  const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 5, 9000);

  scene.add(new THREE.HemisphereLight("#F1F6F8", "#B9A47C", 1.05));
  const sun = new THREE.DirectionalLight("#FFF0D6", 1.9);
  sun.position.set(-900, 1400, 700);
  if (!small) {                               // soft building and tree shadows on larger screens
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -1500, right: 1500, top: 1500, bottom: -1500, near: 100, far: 4000 });
    sun.shadow.bias = -.0004; sun.shadow.normalBias = 1.5;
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
  try { tex = await new THREE.TextureLoader().loadAsync("assets/map-texture.jpg"); } catch (e) {}
  if (tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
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
      uMin: { value: new THREE.Vector2(minX, minZ) }, uSize: { value: new THREE.Vector2(TX, TZ) },
      uDeep: { value: new THREE.Color("#5F8DA6") }, uSky: { value: new THREE.Color("#E9F0F2") }, uSun: { value: SUN },
      uFog: { value: IVORY }, uFogNear: { value: 1800 }, uFogFar: { value: 5200 },
    },
    vertexShader: `varying vec3 vW; varying float vD; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vec4 mv=viewMatrix*w; vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime,uHasTex,uFogNear,uFogFar; uniform sampler2D uTex; uniform vec2 uMin,uSize; uniform vec3 uDeep,uSky,uSun,uFog;
      varying vec3 vW; varying float vD;
      float wave(vec2 p){ float t=uTime;
        return sin(p.x*.031+t*.9)*.5 + sin(p.y*.043-t*.7)*.4 + sin((p.x+p.y)*.071+t*1.3)*.25 + sin((p.x-p.y)*.11-t*1.6)*.15; }
      void main(){
        vec2 uv = (vW.xz - uMin) / uSize;
        vec3 base = uDeep;
        if (uHasTex > .5 && uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) base = texture2D(uTex, vec2(uv.x, 1.-uv.y)).rgb;
        float e = 1.5, h = wave(vW.xz);
        vec3 N = normalize(vec3(-(wave(vW.xz+vec2(e,0.))-h)*1.6, 1., -(wave(vW.xz+vec2(0.,e))-h)*1.6));
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(1. - max(dot(N, V), 0.), 4.);
        vec3 c = mix(base, uSky, fres * .4);
        float spec = pow(max(dot(reflect(-uSun, N), V), 0.), 70.);
        c += vec3(1., .96, .86) * spec * .55;
        c *= .97 + .05 * h;
        float f = smoothstep(uFogNear, uFogFar, vD);
        gl_FragColor = vec4(mix(c, uFog, f), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(W * 3, D * 3), seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.set((minX + maxX) / 2, -1, (minZ + maxZ) / 2);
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
  data.land.forEach((r) => r.forEach((ring) => {
    const g = new THREE.BufferGeometry().setFromPoints(ring.map(([x, z]) => new THREE.Vector3(x, 2.4, z)));
    coast.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#3E5A60", transparent: true, opacity: .35 })));
  }));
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
    const buf = await (await fetch("assets/bldg.bin")).arrayBuffer();
    const a = new Int16Array(buf), n = a.length / 6, step = small ? 3 : 1;
    blist = [];
    for (let i = 0; i < n; i += step) { const o = i * 6; blist.push([a[o] / 4, a[o + 1] / 4, a[o + 2] / 10, a[o + 3] / 10, a[o + 4] / 10, a[o + 5] / 1000]); }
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
    const bm = new THREE.InstancedMesh(bg, bmat, list.length);
    // painted residential façades for most; glass and grey for the taller towers
    const pal = ["#F4F1EA", "#ECE6DA", "#E4DED3", "#F7F5F0", "#DDD3C2", "#E9DCCB", "#D9D7D2", "#EFE7DD", "#E3C9AE", "#D8DEE0"].map((c) => new THREE.Color(c));
    const glass = ["#A9BAC6", "#B9C7CF", "#C9D1D4", "#9DAFBC", "#D2D5D3"].map((c) => new THREE.Color(c));
    const tint = new THREE.Color();
    list.forEach(([x, z, w, dd, h, r], i) => {
      q.setFromAxisAngle(up, r); m4b.compose(v3.set(x, 2.2, z), q, sc.set(w, h, dd));
      bm.setMatrixAt(i, m4b);
      const g = h > 8.5 && i % 3 === 0;   // a few glass towers; most societies are painted
      tint.copy((g ? glass : pal)[(i * 7) % (g ? glass.length : pal.length)]).multiplyScalar(.95 + (i % 11) / 110);
      bm.setColorAt(i, tint);
    });
    bm.castShadow = true; bm.receiveShadow = true; scene.add(bm);
  }
  /* ---------- trees: mangroves along the shore, groves inland ---------- */
  if (data.trees && data.trees.length) {
    const tg = new THREE.IcosahedronGeometry(1, 0);
    const list = small ? data.trees.filter((_, i) => i % 2 === 0) : data.trees;
    const tm = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 }), list.length);
    const mang = [new THREE.Color("#4C6B3B"), new THREE.Color("#567548")], grove = [new THREE.Color("#6E8C4C"), new THREE.Color("#7F9957"), new THREE.Color("#627F45")];
    list.forEach(([x, z, r, m], i) => {
      q.setFromAxisAngle(up, i * 1.7); m4b.compose(v3.set(x, 2.2 + r * .45, z), q, sc.set(r, r * (m ? .55 : .85), r));
      tm.setMatrixAt(i, m4b); tm.setColorAt(i, (m ? mang : grove)[i % (m ? 2 : 3)]);
    });
    tm.castShadow = true; scene.add(tm);
  }

  /* ---------- roads, rail, runway ---------- */
  const roadStyle = { motorway: [7, "#F3EBDA"], trunk: [5, "#F6EFE1"], primary: [3.4, "#FAF5EA"], secondary: [2.2, "#FBF8F1"] };
  Object.entries(roadStyle).forEach(([k, [w, c]], i) => {
    const lines = data.roads[k]; if (!lines || !lines.length) return;
    const casing = { motorway: "#B89C72", trunk: "#B3A58C", primary: "#BDB2A0" }[k];   // darker edge, like a road map
    if (casing) scene.add(new THREE.Mesh(ribbons(lines, w + 2.2, 2.42 + i * .02), new THREE.MeshBasicMaterial({ color: casing })));
    scene.add(new THREE.Mesh(ribbons(lines, w, 2.5 + i * .02), new THREE.MeshBasicMaterial({ color: c })));
  });
  const railMat = new THREE.LineDashedMaterial({ color: "#6E645D", dashSize: 8, gapSize: 6, transparent: true, opacity: .7 });
  data.rail.forEach((l) => { const g = new THREE.BufferGeometry().setFromPoints(l.map(([x, z]) => new THREE.Vector3(x, 2.6, z))); const ln = new THREE.Line(g, railMat); ln.computeLineDistances(); scene.add(ln); });
  data.runway.forEach((l) => {
    scene.add(new THREE.Mesh(ribbon(l, 9, 2.7), new THREE.MeshBasicMaterial({ color: "#3A3330" })));
    scene.add(new THREE.Mesh(ribbon(l, 1, 2.75), new THREE.MeshBasicMaterial({ color: "#FFFFFF" })));
  });

  /* ---------- Atal Setu: raised gold deck on piers, with moving traffic lights ---------- */
  const atalLines = data.atal.slice().sort((a, b) => b.length - a.length);
  const deck = ribbons(atalLines, 8, 14);
  scene.add(new THREE.Mesh(deck, new THREE.MeshStandardMaterial({ color: "#C49A4E", emissive: "#6B4A12", emissiveIntensity: .35, roughness: .5, side: THREE.DoubleSide })));
  const main = atalLines[0];
  const atalCurve = new THREE.CatmullRomCurve3(main.map(([x, z]) => new THREE.Vector3(x, 15, z)));
  const piers = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.2, 1.6, 15, 6), new THREE.MeshStandardMaterial({ color: "#B9A27A" }), 140);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 140; i++) { const p = atalCurve.getPointAt(i / 139); m4.makeTranslation(p.x, 7, p.z); piers.setMatrixAt(i, m4); }
  scene.add(piers);
  const CARS = small ? 24 : 48;
  const cars = new THREE.InstancedMesh(new THREE.SphereGeometry(2.4, 8, 6), new THREE.MeshBasicMaterial({ color: "#FFE7B0" }), CARS);
  scene.add(cars);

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
    carsC.push({ t: tracks[ti], s: r, v: (8 + (i % 7) * 2) * (i % 2 ? 1 : -1), side: i % 2 ? 1.2 : -1.2 });
  }
  const traffic = new THREE.InstancedMesh(new THREE.SphereGeometry(1.1, 6, 4), new THREE.MeshBasicMaterial({ toneMapped: false }), Math.max(1, NCAR));
  const warm = new THREE.Color("#FFE2A8"), red = new THREE.Color("#FF5A4A");
  carsC.forEach((c, i) => traffic.setColorAt(i, c.v > 0 ? warm : red));
  traffic.count = NCAR; scene.add(traffic);
  const posOn = (c, s) => {
    const { l, cum, len } = c.t; s = ((s % len) + len) % len;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < s) lo = m; else hi = m; }
    const f = (s - cum[lo]) / ((cum[hi] - cum[lo]) || 1), a = l[lo], b = l[hi];
    const dx = b[0] - a[0], dz = b[1] - a[1], n = Math.hypot(dx, dz) || 1;
    return [a[0] + dx * f - dz / n * c.side, a[1] + dz * f + dx / n * c.side];
  };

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
  const plane = new THREE.Group();
  const pm = new THREE.MeshStandardMaterial({ color: "#FFFFFF", roughness: .4 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(3, 34, 4, 10), pm); body.rotation.z = Math.PI / 2;
  const wing = new THREE.Mesh(new THREE.BoxGeometry(10, 1, 44), pm);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(6, 10, 1), pm); tail.position.set(-17, 5, 0);
  const stab = new THREE.Mesh(new THREE.BoxGeometry(5, 1, 16), pm); stab.position.set(-17, 1, 0);
  plane.add(body, wing, tail, stab); plane.scale.setScalar(1.3); scene.add(plane);
  const approachStart = rA.clone().addScaledVector(dir, -1400).setY(260);

  /* ---------- labels (HTML, projected each frame) ---------- */
  const labelLayer = document.createElement("div"); labelLayer.className = "map-labels"; box.appendChild(labelLayer);
  const labels = data.labels.map((l) => {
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
        .to(camC, { ...setK("top"), focus: 0, ease: "power1.inOut" });
      pickCam = () => {
        const r = journey.getBoundingClientRect();
        Object.assign(cam, r.top > 0 ? camA : r.bottom > innerHeight + 1 ? camB : camC);
      };
    } else pickCam = () => Object.assign(cam, camA);
    pickCam();
  } else {
    Object.assign(cam, setK(reduce ? "airport" : "overview")); cam.route = 1; cam.focus = 1;
  }

  /* ---------- render loop ---------- */
  const clock = new THREE.Clock(); let running = true, last = performance.now();
  const tmp = new THREE.Vector3(), look = new THREE.Vector3(), fwd = new THREE.Vector3();
  const rA6 = rA.clone().setY(6), rB6 = rB.clone().setY(6);
  // the camera eases towards the scroll position instead of jumping, so motion stays fluid
  const view = Object.assign({}, cam);
  const jcard = document.querySelector(".journey-card"), shead = document.querySelector(".site-head");
  let cardR = { right: 0, top: innerHeight }, headB = 0, frameNo = 0;
  const KEYS = ["px", "py", "pz", "tx", "ty", "tz", "route", "focus", "shift"];
  // adaptive resolution: drop pixel density on slow devices, restore it when there is headroom
  const DPR_MAX = Math.min(devicePixelRatio, small ? 1.5 : 1.75);
  let dpr = DPR_MAX, ft = 16, lastTune = 0;
  function frame() {
    if (!running) return;
    const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
    const t = clock.getElapsedTime();
    ft = ft * .92 + dt * 1000 * .08;
    if (now - lastTune > 2000) {
      lastTune = now;
      const next = ft > 24 ? Math.max(1, dpr - .25) : ft < 15 ? Math.min(DPR_MAX, dpr + .25) : dpr;
      if (next !== dpr) { dpr = next; renderer.setPixelRatio(dpr); renderer.setSize(innerWidth, innerHeight); }
    }
    pickCam();
    const k = reduce ? 1 : 1 - Math.exp(-dt * 3.2);
    for (const key of KEYS) view[key] += (cam[key] - view[key]) * k;
    camera.position.set(view.px, view.py, view.pz);
    camera.lookAt(look.set(view.tx, view.ty, view.tz));
    // on wide screens, move the subject to the right of the journey card
    let ox = 0, oy = 0;
    if (view.shift > .01 && jcard) {
      if (!(frameNo++ % 15)) { cardR = jcard.getBoundingClientRect(); headB = shead ? shead.getBoundingClientRect().bottom : 0; }
      const fw = innerWidth, fh = innerHeight;
      const freeR = fw - cardR.right, freeTop = cardR.top - headB;
      if (freeR >= 280) ox = -(((cardR.right + fw) / 2) - fw / 2);                 // centre in the space right of the card
      else if (freeTop >= 200) oy = (fh / 2) - ((headB + cardR.top) / 2);          // or in the space above it (phones)
      ox *= view.shift; oy *= view.shift;
    }
    if (Math.abs(ox) + Math.abs(oy) > .5) camera.setViewOffset(innerWidth, innerHeight, ox, oy, innerWidth, innerHeight); else camera.clearViewOffset();
    seaMat.uniforms.uTime.value = reduce ? 0 : t;
    routeGeo.setDrawRange(0, Math.floor(routeCount * Math.min(1, view.route) / 6) * 6);
    // traffic along Atal Setu
    for (let i = 0; i < CARS; i++) {
      const u = ((i / CARS) + (reduce ? 0 : t * (i % 2 ? .012 : -.012)) + 10) % 1;
      const p = atalCurve.getPointAt(u); m4.makeTranslation(p.x + (i % 2 ? 1.8 : -1.8), 16.5, p.z); cars.setMatrixAt(i, m4);
    }
    cars.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < NCAR; i++) {
      const c = carsC[i], [x, z] = posOn(c, c.s + c.v * t);
      m4.makeTranslation(x, 3.4, z); traffic.setMatrixAt(i, m4);
    }
    if (NCAR) traffic.instanceMatrix.needsUpdate = true;
    // pin pulse and gentle bob
    head.position.y = 46 + (reduce ? 0 : Math.sin(t * 2) * 2);
    rings.forEach((r, i) => { const k = reduce ? .3 : ((t * .45 + i / 3) % 1); r.scale.setScalar(1 + k * 4); r.material.opacity = (1 - k) * .7; });
    // aircraft: descend along the approach, roll out, repeat
    const c = reduce ? .7 : (t % 22) / 22;
    if (c < .75) { plane.position.lerpVectors(approachStart, rA6, c / .75); }
    else { plane.position.lerpVectors(rA6, rB6, (c - .75) / .25 * .8); }
    plane.lookAt(fwd.copy(plane.position).add(dir)); plane.rotateY(-Math.PI / 2);
    // fog follows altitude so far land fades into the page colour
    scene.fog.near = view.py * 1.4 + 200; scene.fog.far = view.py * 5 + 1800;
    seaMat.uniforms.uFogNear.value = scene.fog.near; seaMat.uniforms.uFogFar.value = scene.fog.far;
    renderer.render(scene, camera);
    // labels
    const w = innerWidth, h = innerHeight;
    for (const l of labels) {
      tmp.copy(l.v).project(camera);
      const on = tmp.z < 1 && tmp.x > -1.1 && tmp.x < 1.1 && tmp.y > -1.1 && tmp.y < 1.1;
      const dist = camera.position.distanceTo(l.v);
      let op = on ? Math.max(0, Math.min(1, 1.6 - dist / 2600)) : 0;
      if (l.k === "office") op = on ? view.focus : 0;
      if (l.k === "home") op *= 1 - view.focus;          // the office tag takes over close up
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
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    if (reduce) requestAnimationFrame(frame);
  });
  document.addEventListener("visibilitychange", () => {
    const was = running; running = !document.hidden; if (running && !was) requestAnimationFrame(frame);
  });
  window.dispatchEvent(new Event("map3d:ready"));
}

start().catch((e) => { console.error(e); fail(); });
