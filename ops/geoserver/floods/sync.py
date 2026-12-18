"""Bounded, last-valid geographic edition publication; no ArcGIS output."""
import json,hashlib,time,os,pathlib,datetime,math,threading
import pg8000.dbapi

def canonical(value):
 return json.dumps(value,ensure_ascii=False,separators=(',',':'),sort_keys=True,allow_nan=False)

def validate(value,minimum=0):
 if value.get('type')!='FeatureCollection' or not isinstance(value.get('features'),list):raise ValueError('Not a feature collection')
 if not minimum<=len(value['features'])<=10000:raise ValueError('Unexpected feature count')
 for feature in value['features']:
  if feature.get('type')!='Feature' or not isinstance(feature.get('properties'),dict):raise ValueError('Invalid feature')
  if feature.get('geometry') is not None and feature['geometry'].get('type') not in ('Point','MultiPoint','LineString','MultiLineString','Polygon','MultiPolygon','GeometryCollection'):raise ValueError('Invalid geometry')
 canonical(value)

def publish(connection,dataset,value,minimum=0,geometry_preparer=None,pause=0,before_batch=None):
 validate(value,minimum);body=canonical(value);edition=hashlib.sha256(body.encode()).hexdigest()
 if dataset in ('stations','snirh_observations'):
  identifiers=set()
  for feature in value['features']:
   code=str(feature['properties'].get('id',''));g=feature.get('geometry') or {};xy=g.get('coordinates',[])
   if not code or code in identifiers or g.get('type')!='Point' or len(xy)!=2 or not all(isinstance(x,(int,float)) and math.isfinite(x) for x in xy) or not (-180<=xy[0]<=180 and -90<=xy[1]<=90):raise ValueError('Incomplete station catalogue')
   identifiers.add(code)
 feature_hash=hashlib.sha256(canonical(value['features']).encode()).hexdigest()
 cur=connection.cursor();cur.execute('SELECT c.edition,COALESCE(e.feature_edition,e.edition),e.feature_sha256 FROM ignispyro_public.floods_current c JOIN ignispyro_public.floods_editions e USING(dataset,edition) WHERE dataset=%s',(dataset,));row=cur.fetchone()
 if row and row[0]==edition:connection.rollback();return {'dataset':dataset,'edition':edition,'changed':False,'count':len(value['features'])}
 metadata=canonical({k:v for k,v in value.items() if k!='features'})
 try:
  cur.execute('SELECT COALESCE(feature_edition,edition) FROM ignispyro_public.floods_editions WHERE dataset=%s AND edition=%s',(dataset,edition));stored=cur.fetchone()
  feature_edition=stored[0] if stored else row[1] if row and row[2]==feature_hash else edition
  if not stored and feature_edition==edition:
   for number,feature in enumerate(value['features']):
    if before_batch and number%50==0:before_batch()
    original=feature.get('geometry');public,quality=geometry_preparer(original) if geometry_preparer else (original,'original')
    cur.execute('INSERT INTO ignispyro_public.floods_features(dataset,edition,fid,properties_json,extra_json,original_geometry_json,geometry_quality,geom) VALUES(%s,%s,%s,%s,%s,%s,%s,ST_SetSRID(ST_GeomFromGeoJSON(%s),4326))',
      (dataset,edition,number,canonical(feature['properties']),canonical({k:v for k,v in feature.items() if k not in ('type','properties','geometry')}),canonical(original),quality,None if public is None else canonical(public)))
    if pause:time.sleep(pause)
  if not stored:cur.execute('INSERT INTO ignispyro_public.floods_editions(dataset,edition,metadata_json,row_count,feature_edition,feature_sha256) VALUES(%s,%s,%s,%s,%s,%s)',(dataset,edition,metadata,len(value['features']),feature_edition,feature_hash))
  cur.execute('SELECT count(*) FROM ignispyro_public.floods_features WHERE dataset=%s AND edition=%s',(dataset,feature_edition));assert cur.fetchone()[0]==len(value['features'])
  cur.execute('INSERT INTO ignispyro_public.floods_current(dataset,edition) VALUES(%s,%s) ON CONFLICT(dataset) DO UPDATE SET edition=EXCLUDED.edition,published_at=now()',(dataset,edition))
  connection.commit()
 except Exception:connection.rollback();raise
 return {'dataset':dataset,'edition':edition,'changed':True,'count':len(value['features'])}

def health():
 mem=int(next(x for x in pathlib.Path('/proc/meminfo').read_text().splitlines() if x.startswith('MemAvailable:')).split()[1]);load=float(pathlib.Path('/proc/loadavg').read_text().split()[1])
 return mem>=524288 and load<=8

def main():
 config=json.loads(pathlib.Path('/private/sync-database.json').read_text());status=pathlib.Path('/state/geoserver-sync.json');previous=json.loads(status.read_text()) if status.exists() else {};cycles=previous.get('cycles',0);last_valid=previous.get('last_valid')
 threading.Thread(target=archive_worker,daemon=True,name='public-archive-refresh').start()
 while True:
  try:
   if not health():time.sleep(30);continue
   conn=pg8000.dbapi.connect(**config);cur=conn.cursor();cur.execute("SET statement_timeout='15s';SET work_mem='2MB';SET max_parallel_workers_per_gather=0");conn.commit();results=[]
   try:
    for dataset,filename,minimum in [('stations','stations.geojson',100),('snirh_observations','snirh-observations.geojson',50)]:
     path=pathlib.Path('/source')/filename;assert path.stat().st_size<=4*1024*1024
     results.append(publish(conn,dataset,json.loads(path.read_text()),minimum))
   finally:conn.close()
   cycles+=1;now=datetime.datetime.now(datetime.timezone.utc).isoformat();last_valid={'utc':now,'datasets':results};record={'utc':now,'status':'valid','cycles':cycles,'datasets':results,'last_valid':last_valid,'source':'NAS existing IPMA/APA collector; observation timestamps preserved','last_valid_preserved':True}
  except Exception as error:record={'utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'deferred_preserving_last_valid','error_type':type(error).__name__,'cycles':cycles,'last_valid':last_valid}
  pending=status.with_suffix('.pending');pending.write_text(json.dumps(record,indent=2));os.replace(pending,status);time.sleep(60)

def archive_worker():
 from archive_refresh import DATASETS,refresh
 fast=['hydraulic_current','hydraulic_parishes','national_expansion'];slow=[x for x in DATASETS if x not in fast]
 next_fast=time.monotonic()+180;next_slow=time.monotonic()+1800;fast_index=0;slow_index=0
 path=pathlib.Path('/state/geoserver-archive-sync.json');history=json.loads(path.read_text()) if path.exists() else {'datasets':{}}
 while True:
  now=time.monotonic()
  if not health():time.sleep(60);continue
  if now>=next_fast:dataset=fast[fast_index%len(fast)];fast_index+=1;next_fast=now+300
  elif now>=next_slow:dataset=slow[slow_index%len(slow)];slow_index+=1;next_slow=now+3600
  else:time.sleep(30);continue
  connection=None
  try:
   connection=pg8000.dbapi.connect(**json.loads(pathlib.Path('/private/import-database.json').read_text()));cur=connection.cursor();cur.execute("SET statement_timeout='15s';SET work_mem='2MB';SET max_parallel_workers_per_gather=0");connection.commit()
   record={'status':'valid','result':refresh(connection,dataset),'utc':datetime.datetime.now(datetime.timezone.utc).isoformat()};record['last_valid']=record['utc']
  except Exception as error:record={'status':'deferred_preserving_last_valid','dataset':dataset,'error_type':type(error).__name__,'utc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'last_valid':history['datasets'].get(dataset,{}).get('last_valid')}
  finally:
   if connection:connection.close()
  history['datasets'][dataset]=record;pending=path.with_suffix('.pending');pending.write_text(json.dumps(history,indent=2));os.replace(pending,path);time.sleep(30)

if __name__=='__main__':main()
