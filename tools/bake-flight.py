import sys, json, base64, time
from playwright.sync_api import sync_playwright
V='/home/claude/vendor/node_modules/'
MAP={'three@0.160.0/':'three/','gsap@3.13.0/dist/':'gsap/dist/','lenis@1.3.32/dist/':'lenis/dist/'}
def route(r):
    u=r.request.url
    for k,v in MAP.items():
        if k in u: return r.fulfill(path=V+v+u.split(k)[1], headers={'Content-Type':'application/javascript'})
    return r.abort()
W,H=int(sys.argv[2]),int(sys.argv[3]); which=sys.argv[1]
N={'intro':10,'a':12,'b':30,'c':17}
PLAN = r"""
(N) => {
  const K = window.__K, gsap = window.gsap;
  const setK = (k) => { const [[a,b,c],[d,e,f]] = K[k]; return {px:a,py:b,pz:c,tx:d,ty:e,tz:f}; };
  const keys = ["px","py","pz","tx","ty","tz","route","focus","shift"];
  const snap = (o) => { const r = {}; for (const k of keys) r[k] = o[k]; return r; };
  const out = [];
  // intro: from the sky down to the overview (eased like the live intro)
  const ov = {...setK("overview"), route:0, focus:0, shift:0}, sky = setK("sky"), ease = gsap.parseEase("power2.inOut");
  for (let i = 0; i < N.intro; i++) { const s = i / (N.intro - 1), k = 1 - ease(s), o = {...ov}; for (const q of ["px","py","pz","tx","ty","tz"]) o[q] += (sky[q] - o[q]) * k; out.push(["intro", o]); }
  const a = {...setK("overview"), route:0, focus:0, shift:0};
  const tA = gsap.timeline({paused:true}).to(a, {...setK("harbour"), ease:"none"});
  for (let i = 1; i < N.a; i++) { tA.progress(i / (N.a - 1)); out.push(["a", snap(a)]); }
  const b = {...setK("harbour"), route:0, focus:0, shift:0};
  const tB = gsap.timeline({paused:true})
    .to(b, {...setK("bridge"), shift:1, duration:1, ease:"power1.inOut"})
    .to(b, {route:1, duration:1.6, ease:"none"}, .4)
    .to(b, {...setK("airport"), duration:1, ease:"power1.inOut"}, 1)
    .to(b, {...setK("office"), focus:1, duration:1.2, ease:"power2.inOut"}, 2)
    .to({}, {duration:.6});
  for (let i = 1; i < N.b; i++) { tB.progress(i / (N.b - 1)); out.push(["b", snap(b)]); }
  const c = {...setK("office"), route:1, focus:1, shift:1};
  const tC = gsap.timeline({paused:true})
    .to(c, {...setK("orbit"), shift:0, ease:"power1.inOut"})
    .to(c, {...setK("top"), focus:0, ease:"power1.inOut"})
    .to(c, {...setK("sky"), ease:"power2.in"});
  for (let i = 1; i < N.c; i++) { tC.progress(i / (N.c - 1)); out.push(["c", snap(c)]); }
  return out;
}
"""
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    d=b.new_page(viewport={'width':W,'height':H})
    d.add_init_script("""(()=>{const mm=window.matchMedia.bind(window);window.matchMedia=(q)=>{if(/max-width:\\s*7|max-width:\\s*10|hover/.test(q)){const o=mm('(min-width:99999px)');return o;}return mm(q);};})()""")
    errs=[]; d.on('pageerror',lambda x:errs.append(str(x)))
    d.route('https://cdn.jsdelivr.net/**',route); d.route('https://i.ytimg.com/**',lambda r:r.abort()); d.route('https://fonts.googleapis.com/**',lambda r:r.abort())
    d.route('**/map3d.min.js',lambda r:r.fulfill(path='/home/claude/bake/map3d-bake.min.js',headers={'Content-Type':'application/javascript'}))
    d.goto('http://localhost:8765/index.html')
    d.wait_for_function('document.documentElement.classList.contains("map3d-ready")',timeout=180000)
    d.wait_for_timeout(9000)  # sharp textures swap in
    plan=d.evaluate(PLAN, N)
    idx=list(range(len(plan))) if which=='all' else [int(x) for x in which.split(',')]
    meta=[]
    t0=time.time()
    for i in idx:
        seg,st=plan[i]
        n0=d.evaluate('window.__done||0')
        d.evaluate('(s)=>{window.__F=s}', st)
        d.wait_for_function(f'(window.__done||0)>={n0+3}',timeout=120000)
        url=d.evaluate('document.querySelector("#mapbg canvas").toDataURL("image/png")')
        open(f'/home/claude/bake/frames/f{i:03d}.png','wb').write(base64.b64decode(url.split(',')[1]))
        meta.append({'i':i,'seg':seg,'py':d.evaluate('window.__py'),'L':d.evaluate('window.__L')})
        print(i,seg,round(time.time()-t0,1),flush=True)
    json.dump({'plan':[s for s,_ in plan],'meta':meta},open(f'/home/claude/bake/meta-{which[:20]}.json','w'))
    print('errors',errs[:5]); b.close()
