import json, math, networkx as nx
from shapely.geometry import LineString, Polygon, Point, box, MultiLineString, mapping
from shapely.ops import polygonize, unary_union, linemerge
g=json.load(open('tools/osm-export.geojson'))['features']
LON0,LON1,LAT0,LAT1=72.90,73.16,18.88,19.12
K=math.cos(math.radians((LAT0+LAT1)/2)); W=1600; S=W/((LON1-LON0)*K); H=round((LAT1-LAT0)*S)
P=lambda lon,lat:((lon-LON0)*K*S,(LAT1-lat)*S)
def proj(geom):
    from shapely.ops import transform
    return transform(lambda x,y,z=None:P(x,y),geom)
frame=box(LON0,LAT0,LON1,LAT1)
byk=lambda k,v=None:[f for f in g if k in f['properties'] and (v is None or f['properties'][k]==v)]
# ---------- sea ----------
coast=[f for f in byk('natural','coastline')]
coast_lines=[LineString(f['geometry']['coordinates']) for f in coast if f['geometry']['type']=='LineString']
islands=[Polygon(f['geometry']['coordinates'][0]) for f in coast if f['geometry']['type']=='Polygon']
merged=linemerge(unary_union(coast_lines))
lines=list(merged.geoms) if hasattr(merged,'geoms') else [merged]
faces=list(polygonize(unary_union([l.intersection(frame) for l in lines]+[frame.boundary])))
from shapely.prepared import prep
pf=[prep(f) for f in faces]; votes=[0]*len(faces)
eps=2e-5
for l in lines:
    c=list(l.coords)
    for (x1,y1),(x2,y2) in zip(c,c[1:]):
        dx,dy=x2-x1,y2-y1; n=math.hypot(dx,dy) or 1
        mx,my=(x1+x2)/2,(y1+y2)/2
        r=Point(mx+dy/n*eps,my-dx/n*eps); lft=Point(mx-dy/n*eps,my+dx/n*eps)  # OSM: water on the right
        for i,f in enumerate(pf):
            if f.contains(r): votes[i]+=1
            if f.contains(lft): votes[i]-=1
sea={i for i,v in enumerate(votes) if v>0}
print('votes',votes,[round(f.area,4) for f in faces])
sea_geom=unary_union([faces[i] for i in sea])
for isl in islands: sea_geom=sea_geom.difference(isl)
water=unary_union([Polygon(f['geometry']['coordinates'][0]).buffer(0) for f in byk('natural','water') if f['geometry']['type']=='Polygon']).intersection(frame)
def d_poly(geom,tol=.9):
    geom=proj(geom).simplify(tol)
    polys=getattr(geom,'geoms',[geom]); out=[]
    for p in polys:
        if p.is_empty or p.area<4: continue
        for ring in [p.exterior,*p.interiors]:
            pts=list(ring.coords); out.append('M'+' L'.join(f'{x:.1f} {y:.1f}' for x,y in pts)+'Z')
    return ''.join(out)
def d_lines(feats,tol=.8):
    ls=[proj(LineString(f['geometry']['coordinates'])).simplify(tol) for f in feats if f['geometry']['type']=='LineString']
    m=linemerge(unary_union(ls)); ms=getattr(m,'geoms',[m])
    return ''.join('M'+' L'.join(f'{x:.1f} {y:.1f}' for x,y in l.coords) for l in ms if l.length>2)
hw=lambda v:[f for f in byk('highway',v) if f['properties'].get('name')!='Atal Setu']
atal=[f for f in byk('highway') if f['properties'].get('name')=='Atal Setu']
# ---------- route along real roads: Atal Setu east end -> Ulwe ----------
G=nx.Graph()
for f in byk('highway'):
    c=f['geometry']['coordinates']
    for a,b in zip(c,c[1:]):
        a,b=tuple(a),tuple(b); G.add_edge(a,b,w=math.dist(P(*a),P(*b)))
atal_pts=[tuple(p) for f in atal for p in f['geometry']['coordinates']]
start=max(atal_pts,key=lambda p:p[0])                      # eastern landing of Atal Setu
ulwe=(73.0215336,18.9707794)
target=min(G.nodes,key=lambda n:math.dist(P(*n),P(*ulwe)))
# OSM ways often stop just short of each other here; join road nodes that are within ~40 m
from collections import defaultdict
cell=defaultdict(list); R=40/111000
for n in list(G.nodes): cell[(int(n[0]/R),int(n[1]/R))].append(n)
for (cx,cy),ns in list(cell.items()):
    for dx in (-1,0,1):
        for dy in (-1,0,1):
            for a in ns:
                for b in cell.get((cx+dx,cy+dy),[]):
                    if a<b and math.dist(a,b)<R: G.add_edge(a,b,w=math.dist(P(*a),P(*b))*1.5)
comp=nx.node_connected_component(G,start)
target=min(comp,key=lambda n:math.dist(P(*n),P(*ulwe)))
path=nx.shortest_path(G,start,target,weight='w')
route=LineString([P(*p) for p in path]+[P(*ulwe)]).simplify(.6)
rd='M'+' L'.join(f'{x:.1f} {y:.1f}' for x,y in route.coords)
ux,uy=P(*ulwe)
# ---------- labels ----------
show={'Navi Mumbai':'city','Ulwe':'big','Panvel':'city','Kharghar':'','Vashi':'','Belapur West':'Belapur','Nerul East':'Nerul','Seawoods West':'Seawoods','Sanpada':'','Kalamboli':'','Taloja':'','Uran':'','Jasai':'','Targhar':'','Ghansoli':'','Turbhe':'','Mankhurd':'','Ghatkopar':'','Shivaji Nagar':'','New Panvel':''}
lab=[]
for f in byk('place'):
    n=f['properties'].get('name')
    if n in show and f['geometry']['type']=='Point':
        x,y=P(*f['geometry']['coordinates']); t=show[n] if show[n] not in ('','city','big') else n
        if n=='Ulwe': continue
        lab.append((x,y,t,'city' if show[n]=='city' else ''))
eleph=[f for f in g if f['properties'].get('name')=='Elephanta Island']
if eleph:
    c=proj(Polygon(eleph[0]['geometry']['coordinates'][0])).centroid; lab.append((c.x,c.y+40,'Elephanta Island','sea'))
rw=[proj(LineString(f['geometry']['coordinates'])) for f in byk('aeroway','runway')]
rc=unary_union(rw).centroid
lab+= [(rc.x+10,rc.y-60,'Navi Mumbai International Airport','air')]
for name,lon,lat in [('Thane Creek',72.984,19.098),('Mumbai Harbour',72.917,18.93)]:
    x,y=P(lon,lat); lab.append((x,y,name,'sea'))
ax,ay=proj(LineString(atal_pts[:40])).interpolate(.35,normalized=True).coords[0]
lab.append((ax,ay-22,'Atal Setu','bridge'))
# ---------- write svg ----------
o=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" class="map-svg">',
'<defs><pattern id="waves" width="34" height="13" patternUnits="userSpaceOnUse"><path d="M0 6.5 q8.5 -5.5 17 0 t17 0" fill="none" stroke="#5F7F8E" stroke-width="1" opacity=".55"/></pattern></defs>',
f'<path d="{d_poly(sea_geom)}" fill="#9DB4C0" fill-opacity=".55"/>',
f'<path d="{d_poly(sea_geom)}" fill="url(#waves)"/>',
f'<path d="{d_poly(water,1.2)}" fill="#9DB4C0" fill-opacity=".5" stroke="#6F8C9A" stroke-width=".6"/>',
f'<path class="coast" d="{d_poly(sea_geom)}" fill="none" stroke="#3F5A66" stroke-width="2" opacity=".85"/>',
f'<path d="{d_lines(byk("railway","rail"))}" fill="none" stroke="#1E1918" stroke-width="1.4" stroke-dasharray="7 5" opacity=".55"/>',
f'<path d="{d_lines(hw("secondary"))}" fill="none" stroke="#1E1918" stroke-width=".9" opacity=".45"/>',
f'<path d="{d_lines(hw("primary"))}" fill="none" stroke="#1E1918" stroke-width="1.4" opacity=".6"/>',
f'<path d="{d_lines(hw("trunk"))}" fill="none" stroke="#1E1918" stroke-width="2.2" opacity=".7"/>',
f'<path d="{d_lines(hw("motorway"))}" fill="none" stroke="#1E1918" stroke-width="3" opacity=".75"/>',
f'<path d="{d_lines(atal)}" fill="none" stroke="#A88440" stroke-width="5" stroke-linecap="round"/>',
''.join(f'<path d="M{" L".join(f"{x:.1f} {y:.1f}" for x,y in r.coords)}" fill="none" stroke="#1E1918" stroke-width="9" stroke-linecap="butt" opacity=".8"/>' for r in rw),
f'<path id="map-route" d="{rd}" fill="none" stroke="#5C1624" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
f'<g id="map-pin" transform="translate({ux:.1f} {uy:.1f})"><circle class="pin-ring" r="16" fill="none" stroke="#5C1624" stroke-width="2"/><circle r="8" fill="#5C1624"/></g>']
for x,y,t,k in lab:
    o.append(f'<text class="ml {k}" data-at="{max(0,min(.9,y/H-.15)):.2f}" x="{x:.0f}" y="{y:.0f}" text-anchor="middle">{t}</text>')
o.append(f'<text class="ml big" data-at="{uy/H-.2:.2f}" x="{ux+22:.0f}" y="{uy+70:.0f}" text-anchor="start">Ulwe</text>')
o.append(f'<text class="ml office" data-at="{uy/H-.16:.2f}" x="{ux+26:.0f}" y="{uy-12:.0f}" text-anchor="start">Regency Properties</text>')
o.append(f'<g transform="translate({W-110} {H-110})" opacity=".85"><circle r="54" fill="none" stroke="#A88440"/><circle r="40" fill="none" stroke="#A88440" stroke-width=".8" stroke-dasharray="2 5"/><path d="M0 -50 L9 0 L0 50 L-9 0 Z" fill="none" stroke="#1E1918" stroke-width="1.2"/><path d="M0 -50 L9 0 L-9 0 Z" fill="#5C1624"/><text class="ml on" x="0" y="-64" text-anchor="middle">N</text></g>')
o.append('</svg>')
svg=''.join(o); open('assets/ulwe-map.svg','w').write(svg)
print('size',len(svg)//1024,'KB','H',H,'sea faces',len(sea),'/',len(faces),'route pts',len(path))
