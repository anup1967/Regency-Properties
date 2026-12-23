import json, math
exec(open('buildmap.py').read().split('# ---------- labels ----------')[0])   # reuses sea/route/roads computed from the OSM export
LAT_C,LON_C=18.9707794,73.0215336           # Ulwe
KX=111320*math.cos(math.radians(LAT_C))/10; KZ=110574/10   # 1 unit = 10 m
def L(lon,lat): return (round((lon-LON_C)*KX,1), round((LAT_C-lat)*KZ,1))
from shapely.ops import transform as T
def tolocal(geom): return T(lambda x,y,z=None: L(x,y), geom)
def polys(geom,tol):
    geom=tolocal(geom).simplify(tol); out=[]
    for p in getattr(geom,'geoms',[geom]):
        if p.geom_type!='Polygon' or p.area<400: continue
        out.append([[ [round(x,1),round(y,1)] for x,y in p.exterior.coords ]]+[[ [round(x,1),round(y,1)] for x,y in r.coords] for r in p.interiors])
    return out
def lines(feats,tol):
    ls=[tolocal(LineString(f['geometry']['coordinates'])).simplify(tol) for f in feats if f['geometry']['type']=='LineString']
    m=linemerge(unary_union(ls)); return [[[round(x,1),round(y,1)] for x,y in l.coords] for l in getattr(m,'geoms',[m]) if l.length>8]
land=frame.difference(sea_geom)
data={
 'unit':'10 m','origin':[LON_C,LAT_C],
 'bounds':[L(LON0,LAT1),L(LON1,LAT0)],
 'land':polys(land,1.5),
 'water':polys(water,1.2),
 'roads':{k:lines(hw(k),1.0) for k in ['motorway','trunk','primary','secondary']},
 'rail':lines(byk('railway','rail'),1.2),
 'atal':lines(atal,0.8),
 'runway':[[list(L(*c)) for c in f['geometry']['coordinates']] for f in byk('aeroway','runway')],
 'route':[list(L(*p)) for p in path]+[list(L(*ulwe))],
 'pin':list(L(*ulwe)),
}
show={'Navi Mumbai':'city','Panvel':'city','Kharghar':'','Vashi':'','Belapur West':'Belapur','Nerul East':'Nerul','Seawoods West':'Seawoods','Sanpada':'','Kalamboli':'','Taloja':'','Uran':'','Jasai':'','Targhar':'','Ghansoli':'','Turbhe':'','Mankhurd':'','Ghatkopar':'','New Panvel':''}
lab=[]
for f in byk('place'):
    n=f['properties'].get('name')
    if n in show and f['geometry']['type']=='Point' and n!='Ulwe':
        t=show[n] if show[n] not in ('','city','big') else n
        lab.append({'t':t,'p':list(L(*f['geometry']['coordinates'])),'k':'city' if show[n]=='city' else 'town'})
lab+= [{'t':'Ulwe','p':list(L(*ulwe)),'k':'home'},{'t':'Thane Creek','p':list(L(72.984,19.098)),'k':'sea'},{'t':'Mumbai Harbour','p':list(L(72.917,18.93)),'k':'sea'},
       {'t':'Elephanta Island','p':list(L(72.933,18.963)),'k':'sea'}]
rwc=unary_union([LineString(f['geometry']['coordinates']) for f in byk('aeroway','runway')]).centroid
lab.append({'t':'Navi Mumbai International Airport','p':list(L(rwc.x,rwc.y+0.004)),'k':'air'})
am=LineString(atal_pts[:60]).interpolate(.5,normalized=True); lab.append({'t':'Atal Setu','p':list(L(am.x,am.y)),'k':'bridge'})
data['labels']=lab
s=json.dumps(data,separators=(',',':'))
open('/home/claude/regency-properties/assets/map3d.json','w').write(s)
print(len(s)//1024,'KB', 'land polys',len(data['land']),'water',len(data['water']), {k:len(v) for k,v in data['roads'].items()}, 'bounds',data['bounds'])
