"""Land uses around zone Y.9-10 from OpenStreetMap, for telling open land from school yards, temple courts and car parks.
Run from the research folder: python ../app/scripts/fetch_land.py"""
import json,urllib.request as u,urllib.parse as up
W,S,E,N=100.5425,13.7720,100.5650,13.7995; bb=f'({S},{W},{N},{E})'
keys=['["landuse"]','["amenity"]','["leisure"]','["construction"]','["building"="construction"]','["tourism"]','["military"]','["office"="government"]','["natural"~"wood|scrub|grassland|water"]']
q='[out:json][timeout:60];('+''.join(f'{t}{k}{bb};' for k in keys for t in ('way','relation'))+');out geom;'
for ep in ('https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter'):
    try: o=json.load(u.urlopen(u.Request(ep,data=up.urlencode({'data':q}).encode(),headers={'User-Agent':'site-data-bake/1.0'}),timeout=90)); break
    except Exception as x: print(ep,x)
json.dump(o,open('dl_osm/land.json','w',encoding='utf8'),ensure_ascii=False)
from collections import Counter
c=Counter()
for x in o['elements']:
    t=x['tags']; c[x['type']+' '+' '.join(f'{k}={t[k]}' for k in ('landuse','amenity','leisure','construction','tourism','military','natural') if k in t)]+=1
print(o['osm3s']['timestamp_osm_base'],len(o['elements'])); [print(n,k) for k,n in c.most_common(70)]
