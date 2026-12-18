"""Private WMS raster source for GeoServer; bounded direct package reads."""
import math,io,json,struct,argparse,threading,hashlib
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit,parse_qs
from xml.sax.saxutils import escape
from PIL import Image
from tpk_reader import TilePackage
ORIGIN=20037508.342787

def render(package,bbox,width,height):
 if not 1<=width<=2048 or not 1<=height<=2048 or len(bbox)!=4 or not all(math.isfinite(x) for x in bbox):raise ValueError('Invalid dimensions')
 west,south,east,north=bbox
 if west>=east or south>=north or any(abs(x)>ORIGIN*1.001 for x in bbox):raise ValueError('Invalid bounding box')
 desired=max((east-west)/width,(north-south)/height)
 level=min(package.levels,key=lambda z:abs(math.log(package.levels[z]/desired)))
 res=package.levels[level];span=res*256
 c0=max(0,math.floor((west+ORIGIN)/span));c1=min(2**level-1,math.ceil((east+ORIGIN)/span-1e-8)-1)
 r0=max(0,math.floor((ORIGIN-north)/span));r1=min(2**level-1,math.ceil((ORIGIN-south)/span-1e-8)-1)
 # Intersect with the stored coverage before counting/reading tiles. A world
 # overview must not enumerate the absent world outside the military archive.
 if package.bounds:
  bx0,by0,bx1,by1=package.bounds
  c0=max(c0,math.floor((bx0+ORIGIN)/span));c1=min(c1,math.ceil((bx1+ORIGIN)/span-1e-8)-1)
  r0=max(r0,math.floor((ORIGIN-by1)/span));r1=min(r1,math.ceil((ORIGIN-by0)/span-1e-8)-1)
 image=Image.new('RGBA',(width,height))
 if c1<c0 or r1<r0:return image
 if (c1-c0+1)*(r1-r0+1)>100:raise ValueError('Request exceeds tile bound')
 mosaic=Image.new('RGBA',((c1-c0+1)*256,(r1-r0+1)*256))
 for row in range(r0,r1+1):
  for column in range(c0,c1+1):
   b=package.tile(level,row,column)
   if b is None:continue
   tile=Image.open(io.BytesIO(b));tile.load()
   if tile.size!=(256,256):raise ValueError('Unexpected stored tile dimensions')
   mosaic.paste(tile.convert('RGBA'),((column-c0)*256,(row-r0)*256))
 left=(west+ORIGIN-c0*span)/res;top=(ORIGIN-north-r0*span)/res
 right=(east+ORIGIN-c0*span)/res;bottom=(ORIGIN-south-r0*span)/res
 bounds=tuple(float(round(v)) if abs(v-round(v))<1e-6 else v for v in (left,top,right,bottom))
 return mosaic.transform((width,height),Image.Transform.EXTENT,bounds,Image.Resampling.BILINEAR)

def server(package,bind,port,endpoint,proof=None,staging=False):
 if staging and bind!='127.0.0.1':raise ValueError('Unverified staging is loopback-only')
 gate=threading.BoundedSemaphore(2)
 def verified():
  if staging:return True
  try:
   d=json.loads(Path(proof).read_text());stat=package.path.stat()
   return d.get('verified') is True and d.get('sha256')=='2e1215325105f4cf826c9cfbe8001cf7526906dee253ca1a3a92a15bb2a88598' and d['bytes']==stat.st_size and d['mtime_seconds']==int(stat.st_mtime)
  except Exception:return False
 class Handler(BaseHTTPRequestHandler):
  def send(self,status,data,mime):
   self.send_response(status);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store' if staging else 'public, max-age=86400');self.end_headers();self.wfile.write(data)
  def do_GET(self):
   if urlsplit(self.path).path=='/health':return self.send(200 if verified() else 503,json.dumps({'verified':verified() and not staging,'staging':staging}).encode(),'application/json')
   if urlsplit(self.path).path!='/ows':return self.send(404,b'Not found','text/plain')
   if len(self.path)>8192:return self.send(414,b'Request too long','text/plain')
   q={k.upper():v[0] for k,v in parse_qs(urlsplit(self.path).query).items()}
   if q.get('SERVICE','WMS').upper()!='WMS' or not verified():return self.send(503,b'Package not verified','text/plain')
   if q.get('REQUEST','').lower()=='getcapabilities':
    xml=f'''<?xml version="1.0"?><WMT_MS_Capabilities version="1.1.1"><Service><Name>OGC:WMS</Name><Title>Carta Militar · arquivo NAS</Title></Service><Capability><Request><GetCapabilities><Format>application/vnd.ogc.wms_xml</Format><DCPType><HTTP><Get><OnlineResource xmlns:xlink="http://www.w3.org/1999/xlink" xlink:type="simple" xlink:href="{escape(endpoint)}?"/></Get></HTTP></DCPType></GetCapabilities><GetMap><Format>image/png</Format><DCPType><HTTP><Get><OnlineResource xmlns:xlink="http://www.w3.org/1999/xlink" xlink:type="simple" xlink:href="{escape(endpoint)}?"/></Get></HTTP></DCPType></GetMap></Request><Exception><Format>application/vnd.ogc.se_xml</Format></Exception><Layer><Title>Carta Militar</Title><SRS>EPSG:3857</SRS><LatLonBoundingBox minx="-13.91" miny="36.22" maxx="-1.72" maxy="42.86"/><Layer queryable="0"><Name>carta_militar</Name><Title>Carta Militar · cache 2019</Title><SRS>EPSG:3857</SRS><BoundingBox SRS="EPSG:3857" minx="-1548080.5453" miny="4332401.8312" maxx="-191902.786" maxy="5290854.3823"/></Layer></Layer></Capability></WMT_MS_Capabilities>'''
    return self.send(200,xml.encode(),'application/vnd.ogc.wms_xml')
   if q.get('REQUEST','').lower()!='getmap' or q.get('LAYERS')!='carta_militar' or q.get('SRS',q.get('CRS'))!='EPSG:3857' or q.get('FORMAT','image/png')!='image/png':return self.send(400,b'Unsupported WMS request','text/plain')
   if not gate.acquire(blocking=False):return self.send(503,b'Busy','text/plain')
   try:
    im=render(package,list(map(float,q['BBOX'].split(','))),int(q['WIDTH']),int(q['HEIGHT']));out=io.BytesIO();im.save(out,format='PNG');self.send(200,out.getvalue(),'image/png')
   except (ValueError,KeyError):self.send(400,b'Invalid map request','text/plain')
   except (OSError,RuntimeError):self.send(503,b'Raster temporarily unavailable','text/plain')
   finally:gate.release()
  def log_message(self,*args):pass
 return ThreadingHTTPServer((bind,port),Handler)

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('package');p.add_argument('--bind',default='127.0.0.1');p.add_argument('--port',type=int,default=45579);p.add_argument('--proof');p.add_argument('--staging',action='store_true');p.add_argument('--endpoint',default='http://127.0.0.1:45579/ows');a=p.parse_args()
 server(TilePackage(a.package),a.bind,a.port,a.endpoint,a.proof,a.staging).serve_forever()
