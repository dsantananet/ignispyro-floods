const test=require('node:test'),assert=require('node:assert/strict');
const {query,read,endpoint}=require('../dist/bgri-wfs.js');
const box=[-8.5,40.1,-8.4,40.3];
const feature=code=>({type:'Feature',properties:{BGRI2021:code,N_INDIVIDUOS:0},geometry:{type:'Polygon',coordinates:[[[-8.5,40.1],[-8.4,40.1],[-8.4,40.2],[-8.5,40.1]]]}});
const response=(features,total)=>({ok:true,json:async()=>({type:'FeatureCollection',features,numberMatched:total})});
test('WFS bbox uses explicit longitude/latitude CRS and stable census ordering',()=>{
 const q=query(box);assert.equal(q.get('srsName'),'urn:ogc:def:crs:OGC:1.3:CRS84');assert.equal(q.get('sortBy'),'BGRI2021 A');assert.ok(q.get('bbox').startsWith('-8.5,40.1,-8.4,40.3,'));assert.ok(endpoint.startsWith('https://ignispyro.pt/'));
 assert.throws(()=>query([0,2,1,1]));assert.throws(()=>query(box,50001));
});
test('complete bounded pagination retains measured zero population',async()=>{
 const offsets=[];const rows=await read(box,{pageSize:1,fetcher:async url=>{const offset=Number(new URL(url).searchParams.get('startIndex'));offsets.push(offset);return response([feature(String(offset))],2);}});
 assert.deepEqual(offsets,[0,1]);assert.equal(rows.length,2);assert.equal(rows[0].properties.N_INDIVIDUOS,0);
});
test('duplicates, edition changes and early exhaustion cannot produce exposure estimates',async()=>{
 for(const mode of ['duplicate','changed','truncated']){
  let call=0;await assert.rejects(read(box,{pageSize:1,fetcher:async()=>{++call;return call===1?response([feature('a')],2):mode==='truncated'?response([],2):response([feature(mode==='duplicate'?'a':'b')],mode==='changed'?3:2);}}));
 }
});
test('invalid upstream response and missing polygon are explicit',async()=>{
 await assert.rejects(read(box,{retries:0,fetcher:async()=>({ok:false,status:503})}),/503/);
 await assert.rejects(read(box,{fetcher:async()=>response([{...feature('a'),geometry:null}],1)}),/Geometria/);
});

test('temporary resource rejection retries only within a bounded budget',async()=>{
 let calls=0;const delays=[];const rows=await read(box,{wait:async ms=>delays.push(ms),fetcher:async()=>++calls<3?{ok:false,status:503,headers:{get:()=> '5'}}:response([feature('a')],1)});assert.equal(calls,3);assert.deepEqual(delays,[5000,5000]);assert.equal(rows[0].properties.N_INDIVIDUOS,0);
 calls=0;await assert.rejects(read(box,{retries:2,wait:async()=>{},fetcher:async()=>{calls++;return {ok:false,status:503};}}),/503/);assert.equal(calls,3);
 calls=0;await assert.rejects(read(box,{wait:async()=>{},fetcher:async()=>{calls++;return {ok:false,status:403};}}),/403/);assert.equal(calls,1);
});
