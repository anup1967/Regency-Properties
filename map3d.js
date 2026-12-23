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
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.75));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  box.appendChild(renderer.domElement);

  const IVORY = new THREE.Color("#F6F1E6");
  const scene = new THREE.Scene();
  scene.background = IVORY.clone();
  scene.fog = new THREE.Fog(IVORY, 1800, 5200);

  const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 5, 9000);

  scene.add(new THREE.HemisphereLight("#fffaf0", "#c9b48f", 1.15));
  const sun = new THREE.DirectionalLight("#fff1d8", 1.6);
  sun.position.set(-900, 1400, 700);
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

  /* ---------- sea: animated water shader ---------- */
  const [[minX, minZ], [maxX, maxZ]] = data.bounds;
  const W = maxX - minX, D = maxZ - minZ;
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDeep: { value: new THREE.Color("#7F9DAD") }, uShallow: { value: new THREE.Color("#B9CDD5") }, uFog: { value: IVORY }, uFogNear: { value: 1800 }, uFogFar: { value: 5200 } },
    vertexShader: `varying vec3 vW; varying float vD; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vec4 mv=viewMatrix*w; vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uDeep,uShallow,uFog; uniform float uFogNear,uFogFar; varying vec3 vW; varying float vD;
      void main(){
        float w = sin(vW.x*.012+uTime*.35)*.5 + sin(vW.z*.017-uTime*.28)*.5 + sin((vW.x+vW.z)*.006+uTime*.2);
        float lines = smoothstep(.975,1.,abs(sin(vW.z*.05 + sin(vW.x*.018+uTime*.4)*1.2))) * (1.-smoothstep(300.,1600.,vD)*.6);
        vec3 c = mix(uDeep,uShallow, .55+.18*w);
        c = mix(c, vec3(1.), lines*.10);
        float f = smoothstep(uFogNear,uFogFar,vD);
        gl_FragColor = vec4(mix(c,uFog,f),1.);
      }`,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(W * 3, D * 3), seaMat);
  sea.rotation.x = -Math.PI / 2; sea.position.set((minX + maxX) / 2, -1, (minZ + maxZ) / 2);
  scene.add(sea);

  /* ---------- land ---------- */
  const landGeo = mergeGeometries(data.land.map((r) => new THREE.ExtrudeGeometry(toShape(r), { depth: 2.2, bevelEnabled: false })));
  landGeo.rotateX(-Math.PI / 2);
  scene.add(new THREE.Mesh(landGeo, new THREE.MeshStandardMaterial({ color: "#F2EADB", roughness: 1 })));
  // coastline edge
  const coast = new THREE.Group();
  data.land.forEach((r) => r.forEach((ring) => {
    const g = new THREE.BufferGeometry().setFromPoints(ring.map(([x, z]) => new THREE.Vector3(x, 2.4, z)));
    coast.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#46616D", transparent: true, opacity: .8 })));
  }));
  scene.add(coast);
  // lakes and creeks inland
  if (data.water.length) {
    const wg = mergeGeometries(data.water.map((r) => new THREE.ShapeGeometry(toShape(r))));
    wg.rotateX(-Math.PI / 2); wg.translate(0, 2.35, 0);
    scene.add(new THREE.Mesh(wg, new THREE.MeshBasicMaterial({ color: "#A7BFCA" })));
  }

  /* ---------- roads, rail, runway ---------- */
  const roadStyle = { motorway: [7, "#4A3F3A"], trunk: [5, "#5B504A"], primary: [3.4, "#6E645D"], secondary: [2, "#9C928A"] };
  Object.entries(roadStyle).forEach(([k, [w, c]], i) => {
    const lines = data.roads[k]; if (!lines || !lines.length) return;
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

  /* ---------- the route from Atal Setu to Ulwe, drawn on scroll ---------- */
  const routeCurve = new THREE.CatmullRomCurve3(data.route.map(([x, z]) => new THREE.Vector3(x, 5, z)), false, "catmullrom", .2);
  const routeGeo = new THREE.TubeGeometry(routeCurve, 320, 1.8, 8, false);
  const routeMat = new THREE.MeshStandardMaterial({ color: "#7A2A22", emissive: "#7A2A22", emissiveIntensity: .5 });
  const route = new THREE.Mesh(routeGeo, routeMat); scene.add(route);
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
  const rings = [0, 1, 2].map(() => { const r = new THREE.Mesh(new THREE.RingGeometry(10, 12.5, 48), new THREE.MeshBasicMaterial({ color: "#7A2A22", transparent: true, side: THREE.DoubleSide })); r.rotation.x = -Math.PI / 2; r.position.y = .5; pin.add(r); return r; });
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
  labels.push({ el: office, v: new THREE.Vector3(px, 92, pz), k: "office" });

  /* ---------- camera choreography ---------- */
  const K = {  // position and look-at target (1 unit = 10 m; x east, z south; Ulwe at 0,0)
    overview: [[700, 1900, 1900], [-250, 0, -450]],
    harbour:  [[-1750, 520, 420], [-500, 0, -260]],
    bridge:   [[-620, 240, 160], [40, 0, -120]],
    airport:  [[ 60, 330, 520], [ 120, 0, -200]],
    office:   [[ px + 260, 300, pz + 470], [ px - 20, 10, pz + (small ? 70 : -40)]],
    orbit:    [[ 760, 520, 260], [ 80, 0, -220]],
    top:      [[  60, 2600, 700], [  0, 0, -350]],
  };
  const cam = { px: 0, py: 0, pz: 0, tx: 0, ty: 0, tz: 0, route: 0, focus: 0, shift: 0 };
  const setK = (k) => { const [[a, b, c], [d, e, f]] = K[k]; return { px: a, py: b, pz: c, tx: d, ty: e, tz: f }; };
  Object.assign(cam, setK("overview"));

  const journey = document.getElementById("journey");
  if (gsap && ST && !reduce) {
    gsap.registerPlugin(ST);
    // whole page: slow drift from the overview towards the harbour
    gsap.timeline({ scrollTrigger: { trigger: document.body, start: "top top", endTrigger: journey || document.body, end: journey ? "top top" : "bottom bottom", scrub: 1.4 } })
      .to(cam, { ...setK("harbour"), ease: "none" });
    if (journey) {
      const jt = gsap.timeline({ scrollTrigger: { trigger: journey, start: "top top", end: "bottom bottom", scrub: 1.2 } });
      jt.to(cam, { ...setK("bridge"), shift: 1, duration: 1, ease: "power1.inOut" })
        .to(cam, { route: 1, duration: 1.6, ease: "none" }, .4)
        .to(cam, { ...setK("airport"), duration: 1, ease: "power1.inOut" }, 1)
        .to(cam, { ...setK("office"), focus: 1, duration: 1.2, ease: "power2.inOut" }, 2)
        .to({}, { duration: .6 });
      gsap.timeline({ scrollTrigger: { trigger: journey, start: "bottom bottom", endTrigger: document.body, end: "bottom bottom", scrub: 1.4 } })
        .fromTo(cam, { ...setK("office"), shift: 1 }, { ...setK("orbit"), shift: 0, ease: "power1.inOut", immediateRender: false })
        .to(cam, { ...setK("top"), ease: "power1.inOut" });
    }
  } else {
    Object.assign(cam, setK(reduce ? "airport" : "overview")); cam.route = 1; cam.focus = 1;
  }

  /* ---------- render loop ---------- */
  const clock = new THREE.Clock(); let running = true, visible = true;
  const tmp = new THREE.Vector3();
  function frame() {
    if (!running) return;
    const t = clock.getElapsedTime();
    camera.position.set(cam.px, cam.py, cam.pz);
    camera.lookAt(cam.tx, cam.ty, cam.tz);
    // on wide screens, move the subject to the right of the journey card
    const sh = innerWidth > 900 ? cam.shift * innerWidth * .2 : 0;
    if (sh > .5) camera.setViewOffset(innerWidth, innerHeight, -sh, 0, innerWidth, innerHeight); else camera.clearViewOffset();
    seaMat.uniforms.uTime.value = reduce ? 0 : t;
    routeGeo.setDrawRange(0, Math.floor(routeCount * Math.min(1, cam.route) / 6) * 6);
    // traffic along Atal Setu
    for (let i = 0; i < CARS; i++) {
      const u = ((i / CARS) + (reduce ? 0 : t * (i % 2 ? .012 : -.012)) + 10) % 1;
      const p = atalCurve.getPointAt(u); m4.makeTranslation(p.x + (i % 2 ? 1.8 : -1.8), 16.5, p.z); cars.setMatrixAt(i, m4);
    }
    cars.instanceMatrix.needsUpdate = true;
    // pin pulse and gentle bob
    head.position.y = 46 + (reduce ? 0 : Math.sin(t * 2) * 2);
    rings.forEach((r, i) => { const k = reduce ? .3 : ((t * .45 + i / 3) % 1); r.scale.setScalar(1 + k * 4); r.material.opacity = (1 - k) * .7; });
    // aircraft: descend along the approach, roll out, repeat
    const c = reduce ? .7 : (t % 22) / 22;
    if (c < .75) { plane.position.lerpVectors(approachStart, rA.clone().setY(6), c / .75); }
    else { plane.position.lerpVectors(rA.clone().setY(6), rB.clone().setY(6), (c - .75) / .25 * .8); }
    plane.lookAt(plane.position.clone().add(dir)); plane.rotateY(-Math.PI / 2);
    // fog follows altitude so far land fades into the page colour
    scene.fog.near = cam.py * .9; scene.fog.far = cam.py * 3.4 + 1200;
    seaMat.uniforms.uFogNear.value = scene.fog.near; seaMat.uniforms.uFogFar.value = scene.fog.far;
    renderer.render(scene, camera);
    // labels
    const w = innerWidth, h = innerHeight;
    for (const l of labels) {
      tmp.copy(l.v).project(camera);
      const on = tmp.z < 1 && tmp.x > -1.1 && tmp.x < 1.1 && tmp.y > -1.1 && tmp.y < 1.1;
      const dist = camera.position.distanceTo(l.v);
      let op = on ? Math.max(0, Math.min(1, 1.6 - dist / 2600)) : 0;
      if (l.k === "office") op = on ? cam.focus : 0;
      l.el.style.opacity = op.toFixed(2);
      if (op > 0) l.el.style.transform = `translate(-50%,-50%) translate(${((tmp.x + 1) / 2 * w).toFixed(1)}px,${((1 - tmp.y) / 2 * h).toFixed(1)}px)`;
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
