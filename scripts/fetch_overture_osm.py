import json,duckdb,urllib.request as u,urllib.parse as up,concurrent.futures as cf
from urllib.parse import urljoin
W,S,E,N=100.5425,13.7720,100.5650,13.7995
get=lambda l: json.load(u.urlopen(l,timeout=40))
base='https://stac.overturemaps.org/2026-12-16.0/buildings/building/collection.json'
items=[urljoin(base,l['href']) for l in get(base)['links'] if l['rel']=='item']
with cf.ThreadPoolExecutor(12) as ex: its=list(ex.map(get,items))
hit=[i for i in its if i['bbox'][0]<=E and W<=i['bbox'][2] and i['bbox'][1]<=N and S<=i['bbox'][3]]
s=set()
for i in hit:
    for a in i['assets'].values():
        for h in [a['href']]+[v.get('href') for v in a.get('alternate',{}).values() if isinstance(v,dict)]:
            if h and h.startswith('s3://overturemaps-us-west-2'): s.add(h)
s=sorted(s); print(s)
d=duckdb.connect(); d.execute("install httpfs;load httpfs;install spatial;load spatial;set s3_region='us-west-2'")
r=d.execute(f"select id,height,num_floors,class,sources[1].dataset src,names.primary nm,ST_AsText(geometry) g from read_parquet({s}) where bbox.xmin<{E} and bbox.xmax>{W} and bbox.ymin<{N} and bbox.ymax>{S}").fetchall()
json.dump(r,open('dl_osm/buildings.json','w',encoding='utf8')); print(len(r))
q=f"""[out:json][timeout:60];(way["highway"]({S},{W},{N},{E});way["waterway"]({S},{W},{N},{E});way["natural"="water"]({S},{W},{N},{E});way["leisure"~"park|pitch|garden"]({S},{W},{N},{E});nwr["railway"~"^(platform|station|halt|subway|light_rail|rail)$"]({S-.004},{W-.004},{N+.004},{E+.004});nwr["public_transport"="platform"]["train"]({S-.004},{W-.004},{N+.004},{E+.004}););out geom tags;"""
for ep in('https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'):
    try:
        o=json.load(u.urlopen(u.Request(ep,data=up.urlencode({'data':q}).encode(),headers={'User-Agent':'site-data-bake/1.0'}),timeout=90)); break
    except Exception as x: print(ep,x)
json.dump(o,open('dl_osm/site.json','w',encoding='utf8'),ensure_ascii=False); print(len(o['elements']))
for x in o['elements']:
    t=x.get('tags',{})
    if 'railway' in t and t['railway'] in('platform','station') or 'waterway' in t or t.get('natural')=='water': print(x['type'],x['id'],{k:v for k,v in t.items() if k in('railway','name:en','name','waterway','natural','width')})
