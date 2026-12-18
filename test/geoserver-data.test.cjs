const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../dist/geoserver-data.js'),'utf8');
function client(fetch){const context={fetch,URLSearchParams,AbortSignal,setTimeout,Date};vm.createContext(context);vm.runInContext(source,context);return context.FloodGeoServer;}
function catalog(row){return {type:'FeatureCollection',numberMatched:20,features:Array.from({length:20},(_,i)=>({properties:i?{dataset:'other'+i}:row}))};}

test('parallel map consumers keep at most one NAS WFS response in flight',async()=>{
 let active=0,maximum=0;
 const api=client(async url=>{active++;maximum=Math.max(maximum,active);await new Promise(resolve=>setTimeout(resolve,5));active--;
  return {ok:true,json:async()=>url.includes('floods_catalog')?catalog({dataset:'stations',edition:'v1',row_count:1,original_metadata:'{}'}):{type:'FeatureCollection',numberMatched:1,features:[{geometry:{type:'Point',coordinates:[-8,39]},properties:{source_id:0,edition:'v1',original_properties:'{"p1":0}',original_extra:'{}'}}]}};
 });
 const results=await Promise.all([api.read('stations.geojson'),api.read('stations.geojson'),api.read('stations.geojson')]);
 assert.equal(maximum,1);assert.equal(results.length,3);assert(results.every(result=>result.features[0].properties.p1===0));
});
test('empty hydraulic footprint preserves the measured discharge and zero area',async()=>{
 const api=client(async()=>({ok:true,json:async()=>catalog({dataset:'hydraulic_current',edition:'v1',row_count:0,original_metadata:JSON.stringify({summary:{discharge_m3s:19.9,overbank_area_m2:0}})})}));
 const data=await api.read('hydraulic-current.geojson');assert.equal(data.features.length,0);assert.equal(data.summary.overbank_area_m2,0);assert.equal(data.summary.discharge_m3s,19.9);
});
test('a changing edition never combines geometry with another edition of observations',async()=>{
 const api=client(async url=>({ok:true,json:async()=>url.includes('floods_catalog')?catalog({dataset:'stations',edition:'v1',row_count:1,original_metadata:'{}'}):{type:'FeatureCollection',numberMatched:1,features:[{properties:{source_id:0,edition:'v2'}}]}}));
 await assert.rejects(api.read('stations.geojson'),/Edição alterada/);
});
test('native properties retain zero, null, arrays and source timestamps',async()=>{
 let request=0;const properties={p1:0,p6:null,rows:[{time:'2026-12-18T18:00Z',mm:0}]};
 const api=client(async()=>({ok:true,json:async()=>++request===1?catalog({dataset:'stations',edition:'v1',row_count:1,original_metadata:'{"source":"IPMA"}'}):{type:'FeatureCollection',numberMatched:1,features:[{geometry:{type:'Point',coordinates:[-8,39]},properties:{source_id:0,edition:'v1',original_properties:JSON.stringify(properties),original_extra:'{"id":"station-a"}'}}]}}));
 const result=await api.read('stations.geojson');assert.deepEqual(JSON.parse(JSON.stringify(result.features[0].properties)),properties);assert.equal(result.features[0].id,'station-a');assert.equal(result.source,'IPMA');
});
