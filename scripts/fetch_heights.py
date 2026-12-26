import json,os,numpy as np,rasterio
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_TIMEOUT='40')
from rasterio.windows import from_bounds
from pyproj import Transformer
T=Transformer.from_crs(4326,32647,always_xy=True)
x0,y0=T.transform(100.5425,13.7720);x1,y1=T.transform(100.5650,13.7995)
x0,y0,x1,y1=[round(v) for v in(x0,y0,x1,y1)]
H=[]
for t in('31','37'):
    m=json.load(open(f'dl_height/m{t}.json')); pre=m.get('uriPrefix','')
    for ts in m['tilesets']:
        for s in ts['sources']:
            a=s.get('affineTransform');d=s.get('dimensions')
            if a and d:
                L,R=a['translateX'],a['translateX']+a['scaleX']*d['width'];Tp,B=a['translateY'],a['translateY']+a['scaleY']*d['height']
                if L<x1 and R>x0 and B<y1 and Tp>y0: H.append((t,pre+s['uris'][0]))
print(H)
S=1.0;out=np.full((int((y1-y0)/S),int((x1-x0)/S)),np.nan,'f4')
from rasterio.enums import Resampling
for t,h in H:
    with rasterio.open(h.replace('gs://','/vsicurl/https://storage.googleapis.com/')) as r:
        print(r.crs,r.bounds,r.res)
        b=r.bounds;a0,b0,a1,b1=max(x0,b.left),max(y0,b.bottom),min(x1,b.right),min(y1,b.top)
        if a1<=a0 or b1<=b0: continue
        a0,b0,a1,b1=np.ceil(a0),np.ceil(b0),np.floor(a1),np.floor(b1)
        z=r.read(2,window=from_bounds(a0,b0,a1,b1,r.transform),out_shape=(int(b1-b0),int(a1-a0)),resampling=Resampling.nearest)
        i=int(y1-b1);j=int(a0-x0);v=out[i:i+z.shape[0],j:j+z.shape[1]];v[:]=np.where(z>-1,z[:v.shape[0],:v.shape[1]],v)
np.save('dl_height/site.npy',out);json.dump([x0,y0,x1,y1],open('dl_height/site.json','w'));print(out.shape,np.isnan(out).mean(),np.nanpercentile(out,[50,90,99,99.9]))
