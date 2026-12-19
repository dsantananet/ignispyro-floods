const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../dist/geoserver-data.js'),'utf8');
function client(fetch){const context={fetch,URLSearchParams,AbortSignal,setTimeout,Date};vm.createContext(context);vm.runInContext(source,context);return context.FloodGeoServer;}
function catalog(row){return {type:'FeatureCollection',numberMatched:20,features:Array.from({length:20},(_,i)=>({properties:i?{dataset:'other'+i}:row}))};}

test('parallel map consumers keep at most one NAS WFS response in flight',async()=>{
 let active=0,maximum=0;
 const api=client(async url=>{active++;maximum=Math.max(maximum,active);await new Promise(resolve=>setTimeout(resolve,5));active--;
  return {ok:true,json:async()=>url.includes('floods_catalog')?catalog({dataset:'basins',edition:'v1',row_count:1,original_metadata:'{}'}):{type:'FeatureCollection',numberMatched:1,features:[{geometry:{type:'Point',coordinates:[-8,39]},properties:{source_id:0,edition:'v1',original_metadata:'{}',original_properties:'{"p1":0}',original_extra:'{}'}}]}};
 });
 const results=await Promise.all([api.read('basins.geojson'),api.read('basins.geojson'),api.read('basins.geojson')]);
 assert.equal(maximum,1);assert.equal(results.length,3);assert(results.every(result=>result.features[0].properties.p1===0));
});
test('empty hydraulic footprint preserves the measured discharge and zero area',async()=>{
 const api=client(async url=>({ok:true,json:async()=>url.includes('floods_catalog')?catalog({dataset:'hydraulic_current',edition:'v1',row_count:0,original_metadata:JSON.stringify({summary:{discharge_m3s:19.9,overbank_area_m2:0}})}):snapshot([])}));
 const data=await api.read('hydraulic-current.geojson');assert.equal(data.features.length,0);assert.equal(data.summary.overbank_area_m2,0);assert.equal(data.summary.discharge_m3s,19.9);
});
test('a changing edition never combines geometry with another edition of observations',async()=>{
 const api=client(async url=>({ok:true,json:async()=>url.includes('floods_catalog')?catalog({dataset:'basins',edition:'v1',row_count:1,original_metadata:'{}'}):{type:'FeatureCollection',numberMatched:1,features:[{properties:{source_id:0,edition:'v2'}}]}}));
 await assert.rejects(api.read('basins.geojson'),/Edição alterada/);
});
test('native properties retain zero, null, arrays and source timestamps',async()=>{
 let request=0;const properties={p1:0,p6:null,rows:[{time:'2026-12-18T18:00Z',mm:0}]};
 const api=client(async()=>({ok:true,json:async()=>({type:'FeatureCollection',numberMatched:1,features:[{geometry:{type:'Point',coordinates:[-8,39]},properties:{source_id:0,edition:'v1',original_metadata:'{"source":"IPMA"}',original_properties:JSON.stringify(properties),original_extra:'{"id":"station-a"}'}}]})}));
 const result=await api.read('basins.geojson');assert.deepEqual(JSON.parse(JSON.stringify(result.features[0].properties)),properties);assert.equal(result.features[0].id,'station-a');assert.equal(result.source,'IPMA');
});

function snapshot(features){return {type:'FeatureCollection',numberMatched:features.length,features};}
function observation(id=0,edition='v2',metadata='{"source":"IPMA"}'){return {geometry:{type:'Point',coordinates:[-8,39]},properties:{source_id:id,edition,original_metadata:metadata,original_properties:'{"p1":0,"p6":null}',original_extra:'{}'}};}
test('live snapshot metadata and observations come from one response without a separate catalog',async()=>{
 let calls=0;const api=client(async url=>{calls++;assert(!url.includes('floods_catalog'));assert.equal(new URL(url).searchParams.get('count'),'1000');return {ok:true,json:async()=>snapshot([observation()])};});const result=await api.read('stations.geojson');assert.equal(calls,1);assert.equal(result.source,'IPMA');assert.equal(result.features[0].properties.p1,0);assert.equal(result.features[0].properties.p6,null);
});
for(const [name,features] of [['mixed live editions',[observation(0,'v1'),observation(1,'v2')]],['mixed live metadata',[observation(0,'v1','{}'),observation(1,'v1','{"changed":true}')]],['duplicate live source IDs',[observation(0),observation(0)]]])test(name+' is rejected',async()=>{const api=client(async()=>({ok:true,json:async()=>snapshot(features)}));await assert.rejects(api.read('stations.geojson'),/Edição alterada/);});
test('truncated live snapshot is rejected',async()=>{const api=client(async()=>({ok:true,json:async()=>({...snapshot([observation()]),numberMatched:227})}));await assert.rejects(api.read('stations.geojson'),/Edição geográfica incompleta/);});

test('historical last-valid response stays usable when a newer catalog is cached',async()=>{
 let calls=0;
 const api=client(async url=>{calls++;assert(!url.includes('floods_catalog'));
  return {ok:true,json:async()=>snapshot([observation(0,'historical-valid','{"source":"archive","days":6}')])};
 });
 const data=await api.read('coimbra-hindcast-2019.geojson');
 assert.equal(calls,1);assert.equal(data.source,'archive');assert.equal(data.days,6);assert.equal(data.features.length,1);
});

test('paginated data never mixes last-valid pages from different editions or metadata',async()=>{
 for(const mixed of ['edition','metadata','duplicate']){
  const api=client(async url=>{const second=Number(new URL(url).searchParams.get('startIndex'))>0;
   const f=observation(second&&mixed!=='duplicate'?1:0,second&&mixed==='edition'?'new':'old',second&&mixed==='metadata'?'{"different":true}':'{}');
   return {ok:true,json:async()=>({...snapshot([f]),numberMatched:2})};
  });
  await assert.rejects(api.read('coimbra-hindcast-frames.geojson'),/Edição alterada/);
 }
});

test('consistent historical pages preserve source order and metadata',async()=>{
 const api=client(async url=>{const second=Number(new URL(url).searchParams.get('startIndex'))>0;
  return {ok:true,json:async()=>({...snapshot([observation(second?1:0,'old','{"source":"archive"}')]),numberMatched:2})};
 });
 const data=await api.read('coimbra-hindcast-frames.geojson');
 assert.equal(data.source,'archive');assert.equal(data.features.length,2);
});
