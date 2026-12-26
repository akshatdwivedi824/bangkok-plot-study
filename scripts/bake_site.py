"""Bake site data to one static JSON in local metres (UTM 47N minus origin). Run from research/."""
import warnings;warnings.filterwarnings('ignore')
import json,sys,numpy as np,collections
from shapely import wkt,STRtree,contains_xy,make_valid
from shapely.geometry import Polygon,LineString,Point,shape,box
from shapely.ops import transform,unary_union
from pyproj import Transformer
T=Transformer.from_crs(4326,32647,always_xy=True).transform
OX,OY=[round(v) for v in T(100.553,13.786)]
loc=lambda g: transform(lambda x,y:tuple(np.array(q)-o for q,o in zip(T(x,y),(OX,OY))),g)
H=np.load('dl_height/site.npy');hx0,hy0,hx1,hy1=json.load(open('dl_height/site.json'))
def hs(g):
    a,b,c,d=g.bounds;xs=np.arange(np.floor(a)+.5,c+1);ys=np.arange(np.floor(b)+.5,d+1);X,Y=np.meshgrid(xs,ys)
    m=contains_xy(g,X.ravel(),Y.ravel());X=X.ravel()[m];Y=Y.ravel()[m]
    if not len(X): X=np.array([g.centroid.x]);Y=np.array([g.centroid.y])
    i=(hy1-(Y+OY)).astype(int);j=((X+OX)-hx0).astype(int);ok=(i>=0)&(j>=0)&(i<H.shape[0])&(j<H.shape[1])
    v=H[i[ok],j[ok]];v=v[np.isfinite(v)]
    return float(np.percentile(v,75)) if len(v) else 0.
rows=json.load(open('dl_osm/buildings.json',encoding='utf8'))
pri=lambda s:0 if 'OpenStreetMap' in s else 1 if 'Google' in s else 2
B=[]
for id,h,nf,cl,src,nm,g in rows:
    g=make_valid(loc(wkt.loads(g)))
    for p in getattr(g,'geoms',[g]):
        if p.geom_type=='Polygon' and p.area>12: B.append((pri(src),-p.area,p,h,nf,nm))
B.sort(key=lambda b:b[:2]);geo=[b[2] for b in B];tr=STRtree(geo);keep=np.zeros(len(B),bool)
for i,b in enumerate(B):
    ov=sum(b[2].intersection(geo[j]).area for j in tr.query(b[2]) if keep[j] and j!=i)
    keep[i]=ov<.3*b[2].area
out=[];val=[];cnt=collections.Counter()
for i,(p,_,g,h,nf,nm) in enumerate(B):
    if not keep[i]: continue
    e=hs(g); tag=h or (nf*3.2 if nf else None)
    if tag and tag>6: val.append((tag,e,nm))
    f=1 if tag else 0; hh=tag or max(3.2,e); cnt['src%d'%p]+=1;cnt['tagged' if tag else 'est']+=1
    s=g.simplify(.35);c=np.round(np.array(s.exterior.coords)[:-1]*10).astype(int).ravel().tolist()
    out.append([round(hh,1),f,c])
print(len(rows),'->',len(out),dict(cnt)); v=np.array([(a,b) for a,b,_ in val]);d=v[:,1]-v[:,0]
print('height check n',len(v),'median err %.1f  median abs %.1f'%(np.median(d),np.median(abs(d))))
for lo,hi in((6,15),(15,30),(30,60),(60,300)):
    m=(v[:,0]>=lo)&(v[:,0]<hi); print(lo,hi,m.sum(),'med ratio %.2f'%np.median(v[m,1]/v[m,0]) if m.any() else '')
kg=[geo[i] for i in range(len(B)) if keep[i]];kt=STRtree(kg)
el=json.load(open('dl_osm/site.json',encoding='utf8'))['elements'];roads=[];water=[];green=[];rail=[];plat=[];st=[]
rng=dict(motorway=(20,40),trunk=(20,60),primary=(20,40),secondary=(12,30),tertiary=(8,20),residential=(4,8),unclassified=(4,8),service=(3,8),living_street=(4,8))
car=set(rng)|{k+'_link' for k in('motorway','trunk','primary','secondary','tertiary')}
def width(l,k):
    w=[]
    for s in np.arange(4,l.length-3,6):
        p=l.interpolate(s);q=l.interpolate(s+.5);t=np.array([q.x-p.x,q.y-p.y]);t/=np.hypot(*t);n=np.array([-t[1],t[0]]);r=[]
        for sg in(1,-1):
            ray=LineString([(p.x,p.y),tuple(np.array([p.x,p.y])+sg*n*35)]);ds=[ray.intersection(kg[j]).distance(Point(p)) for j in kt.query(ray,'intersects')]
            r.append(min(ds) if ds else 35)
        if min(r)>.3 and max(r)<30: w.append(sum(r))
    lo,hi=rng.get(k.replace('_link',''),(4,12))
    return (float(np.clip(np.percentile(w,25),lo,hi)),1) if len(w)>=3 else ({'service':4,'residential':6,'unclassified':6,'tertiary':12,'secondary':16}.get(k,lo),0)
for x in el:
    t=x.get('tags',{});G=x.get('geometry')
    if x['type']=='node' and t.get('railway')=='station': p=loc(Point(x['lon'],x['lat']));st.append([t.get('name:en'),t.get('name'),round(p.x,1),round(p.y,1)]);continue
    if not G or len(G)<2: continue
    l=loc(LineString([(q['lon'],q['lat']) for q in G]));c=np.round(np.array(l.coords),1);C=c.ravel().tolist();hw=t.get('highway')
    lay=int(t.get('layer','0')) if t.get('layer','0').lstrip('-').isdigit() else 0
    if hw in car:
        if t.get('tunnel')=='yes': continue
        w,m=width(l,hw);roads.append(dict(k=hw,n=t.get('name:en') or t.get('name') or '',t=t.get('name',''),w=round(w*2)/2,m=m,b=int(t.get('bridge')=='yes' or lay>0),p=int(t.get('access') in('private','no')),l=int(t['lanes']) if t.get('lanes','').isdigit() else 0,o=int(t.get('oneway')=='yes'),c=C))
    elif 'waterway' in t and t.get('tunnel') not in('yes','culvert'): water.append(dict(n=t.get('name:en',''),line=1,c=C))
    elif t.get('natural')=='water' and len(G)>3: water.append(dict(n='',line=0,c=C))
    elif 'leisure' in t and len(G)>3: green.append(C)
    elif t.get('railway')=='platform' or t.get('public_transport')=='platform': plat.append(C)
    elif t.get('railway') in('rail','light_rail','subway'): rail.append(dict(k=t['railway'],n=t.get('name:en',''),b=int(t.get('bridge')=='yes' or lay>0),u=int(t.get('tunnel')=='yes' or lay<0),c=C))
z=loc(shape(json.load(open('zone_y9_10.geojson'))['geometry']))
print('zone',z.is_valid,round(z.area),z.bounds,'plat',len(plat),'st',st)
for P in plat: print(' plat',np.reshape(P,(-1,2)).mean(0).round())
print(collections.Counter((r['k'],r['w']) for r in roads if r['k'] in('residential','secondary','primary','tertiary') and Point(r['c'][0],r['c'][1]).within(z)).most_common(30))
for r in roads:
    if 'Inthamara Road' in r['n'] or 'Sutthisan' in r['n']: print(r['n'],r['k'],r['w'],r['m'],end='; ')
json.dump(dict(origin=[OX,OY],zone=np.round(np.array(z.exterior.coords)[:-1],2).ravel().tolist(),b=out,roads=roads,water=water,green=green,rail=rail,plat=plat,st=st),open('../app/public/data/site.json','w',encoding='utf8'),ensure_ascii=False,separators=(',',':'))
