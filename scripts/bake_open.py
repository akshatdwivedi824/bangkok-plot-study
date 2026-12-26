"""Find open land in zone Y.9-10: land with no mapped building, big enough and wide enough to build on, that reaches a public road.
Open land is not the same as vacant or for sale; what the map says about each piece is kept with it. Run from the research folder."""
import warnings;warnings.filterwarnings('ignore')
import json,numpy as np
from shapely import STRtree,contains_xy,make_valid
from shapely.geometry import Polygon,LineString,Point
from shapely.ops import transform,unary_union,polygonize
from pyproj import Transformer
T=Transformer.from_crs(4326,32647,always_xy=True).transform; B=Transformer.from_crs(32647,4326,always_xy=True).transform
d=json.load(open('../app/public/data/site.json',encoding='utf8')); OX,OY=d['origin']
pr=lambda c,k=1:np.array(c,float).reshape(-1,2)*k
poly=lambda c,k=1:make_valid(Polygon(pr(c,k)))
zone=poly(d['zone']); bld=[poly(b[2],.1) for b in d['b']]; bt=STRtree(bld)
PUB={'trunk','primary','secondary','tertiary','residential','unclassified','living_street'}|{k+'_link' for k in('trunk','primary','secondary','tertiary')}
row=lambda r:60 if r['n']=='Vibhavadi Rangsit Road' else max(3,r['w'])
pub=[r for r in d['roads'] if r['k'] in PUB and not r['b'] and not r['p'] and len(r['c'])>3]
roads=[LineString(pr(r['c'])).buffer(row(r)/2,cap_style=2) for r in pub]
other=[LineString(pr(r['c'])).buffer((14 if r['k'].startswith('motorway') else r['w'])/2+(1 if r['b'] else 0),cap_style=2) for r in d['roads'] if (r['b'] or r['k'].startswith('motorway')) and len(r['c'])>3]
def shp(x):
    f=lambda g:[tuple(np.array(T(p['lon'],p['lat']))-(OX,OY)) for p in g]
    if x['type']=='way':
        g=f(x['geometry']); return make_valid(Polygon(g)) if len(g)>3 and g[0]==g[-1] else None
    L=[LineString(f(m['geometry'])) for m in x['members'] if m['type']=='way' and m.get('role')!='inner' and len(m.get('geometry',[]))>1]
    p=list(polygonize(unary_union(L))) if L else []; return unary_union(p) if p else None
use=[]
for x in json.load(open('dl_osm/land.json',encoding='utf8'))['elements']:
    g=shp(x)
    if g is not None and not g.is_empty: use.append((x['tags'],g,x))
NO=dict(amenity={'school','university','college','kindergarten','childcare','hospital','clinic','place_of_worship','marketplace','fuel','police','fire_station','post_office','townhall','bus_station'},leisure={'park','pitch','swimming_pool','sports_centre','stadium','playground','track','garden','dog_park','sports_hall','recreation_ground'},landuse={'military','railway','recreation_ground','religious','cemetery','education','institutional'},natural={'water'},tourism={'museum','attraction','hotel'},military=None,office={'government'})
def barred(t): return any(k in t and (v is None or t[k] in v) for k,v in NO.items())
SITE=lambda t:'construction' in t or t.get('landuse')=='construction' or t.get('building')=='construction'
sites=unary_union([g for t,g,_ in use if SITE(t) and t.get('construction')!='subway'])
no=[g for t,g,_ in use if barred(t)]
canal=[LineString(pr(w['c'])).buffer(6 if w['n'] else 2.5) if w['line'] else poly(w['c']) for w in d['water'] if len(w['c'])>5 or w['line']]
rail=[LineString(pr(r['c'])).buffer(5) for r in d['rail'] if not r['u']]; plat=[poly(p) for p in d['plat'] if len(p)>5]
free=zone
for name,l in dict(bld=[bld[i].buffer(.4).difference(sites) for i in bt.query(zone)],roads=roads,other=other,no=no,green=[poly(g) for g in d['green'] if len(g)>5],canal=canal,rail=rail,plat=plat).items():
    free=free.difference(unary_union([g for g in l if g.intersects(zone)])); print(name,round(free.area))
H=np.load('dl_height/site.npy');hx0,hy0,hx1,hy1=json.load(open('dl_height/site.json'))
def built(g):
    a,b,c,e=g.bounds;X,Y=np.meshgrid(np.arange(a+.5,c,1),np.arange(b+.5,e,1));m=contains_xy(g,X.ravel(),Y.ravel());X,Y=X.ravel()[m],Y.ravel()[m]
    i=(hy1-(Y+OY)).astype(int);j=((X+OX)-hx0).astype(int);ok=(i>=0)&(j>=0)&(i<H.shape[0])&(j<H.shape[1]);v=np.nan_to_num(H[i[ok],j[ok]]);return float((v>2.5).mean()) if len(v) else 1.
out=[]
R=8
for g in (lambda q:getattr(q,'geoms',[q]))(free.buffer(-R).buffer(R,join_style=2,mitre_limit=2).intersection(free)):
    for p in getattr(g.buffer(-3).buffer(3,join_style=2),'geoms',[g]):
        if p.geom_type!='Polygon' or p.area<500: continue
        s=Polygon(p.exterior).simplify(1.2); front={}
        for r,b in zip(pub,roads):
            if b.distance(s)<3:
                l=s.exterior.intersection(b.buffer(3)).length
                if l>4: front[r['n'] or '']=front.get(r['n'] or '',0)+l
        if not front: continue
        tags=sorted(((t,g2.intersection(p).area/p.area) for t,g2,_ in use if g2.intersects(p)),key=lambda q:-q[1])
        has=lambda f:sum(a for t,a in tags if f(t)); kind='park' if has(lambda t:t.get('amenity') in('parking','parking_space'))>.4 else 'site' if has(lambda t:'construction' in t or t.get('landuse')=='construction' or t.get('building')=='construction')>.3 else 'grass' if has(lambda t:t.get('landuse') in('grass','meadow','brownfield','greenfield') or t.get('natural') in('scrub','wood','grassland'))>.4 else 'open'
        near=sum(bld[i].buffer(4).intersection(p.exterior).length for i in bt.query(p.buffer(5)))/p.exterior.length
        n=s.exterior; out.append(dict(p=np.round(np.array(n.coords)[:-1],1).ravel().tolist(),a=round(s.area),k=kind,r=max(front,key=front.get),f=round(max(front.values())),h=round(built(p),2),holes=round(Polygon(p.exterior).area-p.area),n=len(n.coords)-1,fit=round(p.area/p.minimum_rotated_rectangle.area,2),near=round(min(near,1),2),ll=[round(v,6) for v in B(p.representative_point().x+OX,p.representative_point().y+OY)][::-1],t=[({k:v for k,v in t.items() if k in('landuse','amenity','leisure','natural','name','name:en','access','parking','building','construction')},round(a,2)) for t,a in tags[:3] if a>.1]))
# Looked at one by one on satellite imagery taken 5 March 2026 (Esri World Imagery, for checking only). Kept: overgrown, cleared or used as a surface car park.
# Left out: gardens of a house, condo grounds, forecourts, yards in use. Kind, a point inside (local metres), and a trim where the outline caught a building.
KEEP=[
    ('green',712,835,[706.9, 976.7, 700.7, 874.5, 694.9, 717.7, 832.0, 718.6, 830.4, 977.5]),
    ('green',144,225,[68.8, 251.5, 221.6, 252.5, 222.1, 182.5, 69.2, 181.5]),
    ('green',-418,-526),
    ('green',114,-257),
    ('green',540,276),
    ('green',818,391),
    ('green',90,1000),
    ('green',127,-194),
    ('green',601,1011),
    ('green',-445,-592),
    ('green',68,40),
    ('green',169,-373),
    ('green',428,988),
    ('green',109,-129),
    ('green',444,664),
    ('green',601,790),
    ('green',58,-63),
    ('green',270,608),
    ('green',67,129),
    ('green',174,-419),
    ('green',-137,81),
    ('green',433,-64),
    ('green',162,823),
    ('green',816,351),
    ('green',266,844),
    ('green',379,476),
    ('green',402,82),
    ('green',-62,706),
    ('bare',623,177,[574.5, 252.8, 694.1, 253.6, 695.1, 99.0, 575.5, 98.2]),
    ('bare',-441,-432),
    ('bare',-8,797),
    ('park',-168,370),
    ('park',531,161),
    ('park',-258,-105),
    ('park',-231,-43),
    ('park',82,523),
]
out.sort(key=lambda o:-o['a']); json.dump(out,open('dl_osm/open.json','w',encoding='utf8'),ensure_ascii=False)
import sys;sys.stdout.reconfigure(encoding='utf8')
from collections import Counter; print(len(out),Counter(o['k'] for o in out),'over 800:',sum(o['a']>800 for o in out))
for i,o in enumerate(out[:12]): print(i,o['k'],o['a'],'n',o['n'],'fit',o['fit'],'built',o['h'],'holes',o['holes'],'front',o['f'],o['r'][:26],o['ll'],str(o['t'])[:150])

plots=[]; ends=unary_union([LineString(pr(r['c'])).buffer(row(r)/2+.15) for r in pub])
for k,x,y,*c in KEEP:
    hit=[o for o in out if Polygon(pr(o['p'])).buffer(0).contains(Point(x,y))]
    if not hit: print('LOST',k,x,y); continue
    g=Polygon(pr(hit[0]['p'])).buffer(0)
    if c:
        g=g.intersection(Polygon(pr(c[0]))); g=max(getattr(g,'geoms',[g]),key=lambda q:q.area)
    g=g.difference(ends); g=max(getattr(g,'geoms',[g]),key=lambda q:q.area)
    s=g.buffer(-4,join_style=2).buffer(4,join_style=2).intersection(g); s=max(getattr(s,'geoms',[s]),key=lambda q:q.area).simplify(1.5); front={}
    for r,b in zip(pub,roads):
        if b.distance(s)<3:
            l=s.exterior.intersection(b.buffer(3)).length
            if l>4: front.setdefault(r['n'],[0,row(r)])[0]+=l
    if not front: print('NO ROAD',k,x,y,round(s.area)); continue
    n=max(front,key=lambda q:front[q][0]); on=sum(bld[i].intersection(s).area for i in bt.query(s))
    if on>.03*s.area: print('BUILT ON',k,x,y,round(on))
    s=Polygon(np.round(np.array(s.exterior.coords),1)) # the area of exactly what is drawn
    plots.append(dict(k=k,a=int(s.area+.5),r=n,w=round(front[n][1],1),f=round(front[n][0]),p=np.round(np.array(s.exterior.coords)[:-1],1).ravel().tolist(),c=[round(v,1) for v in s.representative_point().coords[0]]))
plots.sort(key=lambda o:-o['a']); json.dump(dict(imagery='2026-03-05',plots=plots),open('../app/public/data/open.json','w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
print(len(plots),'plots',Counter(o['k'] for o in plots)); [print(o['k'],o['a'],len(o['p'])//2,o['r'],o['w'],o['f']) for o in plots]
