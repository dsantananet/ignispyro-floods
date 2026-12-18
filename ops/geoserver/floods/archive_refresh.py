"""One public GitHub geographic copy per hour, streamed and last-valid."""
import pathlib,json,hashlib,time,urllib.request,urllib.error
import ijson
from ijson.common import ObjectBuilder
from sync import canonical,health

DATASETS=['basins','caop2021','coimbra_hindcast_2019','coimbra_hindcast_frames','coimbra_observed_2019','dams','hydraulic_coverage','hydraulic_current','hydraulic_parishes','hydraulic_q10_parishes','hydraulic_q10','hydro_catalogue','national_expansion','parishes','risk','risk1000','risk20','rivers']
def metadata(path):
 result={};key=None;builder=None
 with path.open('rb') as stream:
  for prefix,event,value in ijson.parse(stream,use_float=True):
   if prefix=='' and event in ('map_key','end_map'):
    if builder is not None:result[key]=builder.value;builder=None
    key=value if event=='map_key' else None
    if key and key!='features':builder=ObjectBuilder()
   elif builder is not None:builder.event(event,value)
 if result.get('type')!='FeatureCollection' or 'parts' in result:raise ValueError('Incomplete geographic archive')
 if len(canonical(result))>65536:raise ValueError('Excessive metadata')
 return result

def refresh(connection,dataset):
 if dataset not in DATASETS:raise ValueError('Unpublished public source')
 filename=dataset.replace('_','-')+'.geojson' if dataset not in ('hydro_catalogue',) else 'hydro_catalogue.geojson'
 path=pathlib.Path('/state/archive-download.pending');digest=hashlib.sha256();size=0
 request=urllib.request.Request('https://dsantananet.github.io/ignispyro-floods/data/'+filename,headers={'User-Agent':'IGNISPYRO-Floods/1.0 (+https://ignispyro.pt)'})
 with urllib.request.urlopen(request,timeout=45) as response,path.open('wb') as output:
  while True:
   if not health():raise RuntimeError('Defer archive refresh until resources recover')
   tick=time.monotonic();chunk=response.read(65536)
   if not chunk:break
   size+=len(chunk)
   if size>20000000:raise ValueError('Archive exceeds bounded source size')
   output.write(chunk);digest.update(chunk);time.sleep(max(0,.25-(time.monotonic()-tick)))
 edition=digest.hexdigest();root=metadata(path);cur=connection.cursor()
 try:
  cur.execute('SELECT c.edition,e.row_count,COALESCE(e.feature_edition,e.edition),e.feature_sha256 FROM ignispyro_public.floods_current c JOIN ignispyro_public.floods_editions e USING(dataset,edition) WHERE c.dataset=%s',(dataset,));previous=cur.fetchone()
  if previous and previous[0]==edition:connection.rollback();return {'dataset':dataset,'changed':False,'edition':edition,'count':previous[1]}
  cur.execute('SELECT row_count,COALESCE(feature_edition,edition) FROM ignispyro_public.floods_editions WHERE dataset=%s AND edition=%s',(dataset,edition));stored=cur.fetchone();count=0;feature_edition=edition
  if stored:count,feature_edition=stored
  else:
   feature_digest=hashlib.sha256(b'[')
   with path.open('rb') as stream:
    for feature in ijson.items(stream,'features.item',use_float=True):
     if count:feature_digest.update(b',')
     feature_digest.update(canonical(feature).encode());count+=1
     if count>10000:raise ValueError('Too many geographic features')
   feature_digest.update(b']');feature_hash=feature_digest.hexdigest()
   if previous and previous[1] and not .9*previous[1]<=count<=2*previous[1]:raise ValueError('Unexpected catalogue reduction or expansion')
   if previous and previous[3]==feature_hash:feature_edition=previous[2]
  if not stored and feature_edition==edition:
   count=0
   with path.open('rb') as stream:
    for feature in ijson.items(stream,'features.item',use_float=True):
     if count%50==0 and not health():raise RuntimeError('Defer geographic archive ingestion')
     if count>=10000 or feature.get('type')!='Feature' or not isinstance(feature.get('properties'),dict):raise ValueError('Invalid geographic feature')
     original=feature.get('geometry');raw=None if original is None else canonical(original)
     cur.execute("INSERT INTO ignispyro_public.floods_features(dataset,edition,fid,properties_json,extra_json,original_geometry_json,geometry_quality,geom) SELECT %s,%s,%s,%s,%s,%s,CASE WHEN g IS NOT NULL AND NOT ST_IsValid(g) THEN 'repaired_postgis_original_preserved' ELSE 'original' END,CASE WHEN g IS NOT NULL AND NOT ST_IsValid(g) THEN ST_MakeValid(g) ELSE g END FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON(%s),4326) g) source",(dataset,edition,count,canonical(feature['properties']),canonical({k:v for k,v in feature.items() if k not in ('type','properties','geometry')}),canonical(original),raw))
     count+=1;time.sleep(.02)
  if not stored:cur.execute('INSERT INTO ignispyro_public.floods_editions(dataset,edition,metadata_json,row_count,feature_edition,feature_sha256) VALUES(%s,%s,%s,%s,%s,%s)',(dataset,edition,canonical(root),count,feature_edition,feature_hash))
  cur.execute('INSERT INTO ignispyro_public.floods_current(dataset,edition) VALUES(%s,%s) ON CONFLICT(dataset) DO UPDATE SET edition=EXCLUDED.edition,published_at=now()',(dataset,edition));connection.commit()
  return {'dataset':dataset,'changed':True,'edition':edition,'count':count,'source_bytes':size}
 except Exception:connection.rollback();raise
