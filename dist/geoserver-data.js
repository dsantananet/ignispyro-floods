/* Public-source data only. GeoServer editions remain atomic and auditable. */
(function(root){
 'use strict';
 const endpoint='https://ignispyro.pt/mission-control/ogc';
 const datasets=new Set(['basins','caop2021','coimbra_hindcast_2019','coimbra_hindcast_frames','coimbra_observed_2019','dams','hydraulic_coverage','hydraulic_current','hydraulic_parishes','hydraulic_q10_parishes','hydraulic_q10','hydro_catalogue','national_expansion','parishes','risk','risk1000','risk20','rivers','snirh_observations','stations']);
 const queue=[];let active=0,catalog=null,catalogMinute=-1,generation=0;
 function drain(){while(active<1&&queue.length){active++;queue.shift()();}}
 function request(parameters){return new Promise((resolve,reject)=>{queue.push(async()=>{
  try{
   for(let attempt=0;attempt<5;attempt++){
    const response=await root.fetch(endpoint+'?'+new URLSearchParams(parameters),{credentials:'omit',signal:AbortSignal.timeout(60000)});
    if(response.ok){resolve(await response.json());return;}
    if(response.status<500||attempt===4)throw Error('GeoServer · HTTP '+response.status);
    await new Promise(done=>setTimeout(done,1500*(attempt+1)));
   }
  }catch(error){reject(error);}finally{active--;drain();}
 });drain();});}
 function query(layer,startIndex=0,count=100){return {service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:'ignispyro_public:floods_'+layer,outputFormat:'application/json',srsName:'urn:ogc:def:crs:OGC:1.3:CRS84',count:String(count),startIndex:String(startIndex),sortBy:layer==='catalog'?'dataset A':'source_id A'};}
 async function editions(){
  const minute=Math.floor(Date.now()/60000);
  if(catalog&&minute===catalogMinute)return catalog;
  catalogMinute=minute;catalog=request(query('catalog',0,100+generation%10)).then(page=>{
   if(page.type!=='FeatureCollection'||page.features.length!==20||Number(page.numberMatched)!==20)throw Error('Catálogo geográfico incompleto');
   return new Map(page.features.map(f=>[f.properties.dataset,f.properties]));
  }).catch(error=>{catalog=null;throw error;});return catalog;
 }
 async function readOnce(filename){
  const dataset=filename.replace(/\.geojson$/,'').replace(/-/g,'_');
  if(!filename.endsWith('.geojson')||!datasets.has(dataset))throw Error('Camada não publicada');
  // Live observations carry their own metadata in the same PostgreSQL view.
  // Read each bounded collection in one response: independently cached catalog
  // and page requests can legitimately belong to different valid editions.
  if(dataset==='stations'||dataset==='snirh_observations'){
   const page=await request(query(dataset,0,1000));
   const expected=Number(page.numberMatched);
   if(page.type!=='FeatureCollection'||!Array.isArray(page.features)||!Number.isInteger(expected)||expected<0||expected>1000||page.features.length!==expected)throw Error('Edição geográfica incompleta');
   if(expected){
    const first=page.features[0].properties,seen=new Set();
    if(typeof first.edition!=='string'||!first.edition||typeof first.original_metadata!=='string')throw Error('Edição sem metadados');
    const features=page.features.map(feature=>{
     const p=feature.properties;
     if(p.edition!==first.edition||p.original_metadata!==first.original_metadata||seen.has(p.source_id))throw Error('Edição alterada durante a leitura');
     seen.add(p.source_id);
     return {type:'Feature',...JSON.parse(p.original_extra),geometry:feature.geometry,properties:JSON.parse(p.original_properties)};
    });
    return {...JSON.parse(first.original_metadata),type:'FeatureCollection',features};
   }
   const empty=(await editions()).get(dataset);
   if(!empty||Number(empty.row_count)!==0)throw Error('Edição geográfica incompleta');
   return {...JSON.parse(empty.original_metadata),type:'FeatureCollection',features:[]};
  }
  // Every non-empty public view includes its own immutable edition metadata.
  // A busy NAS may preserve an older valid page while its catalog is newer.
  // Derive the snapshot from that page, then reject mixed subsequent pages.
  const firstPage=await request(query(dataset,0,100+generation%10));
  const expected=Number(firstPage.numberMatched);
  if(firstPage.type!=='FeatureCollection'||!Array.isArray(firstPage.features)||!Number.isInteger(expected)||expected<0||expected>10000)throw Error('Edição geográfica incompleta');
  if(expected===0){
   const empty=(await editions()).get(dataset);
   if(firstPage.features.length||!empty||Number(empty.row_count)!==0)throw Error('Edição geográfica incompleta');
   return {...JSON.parse(empty.original_metadata),type:'FeatureCollection',features:[]};
  }
  const entry=firstPage.features[0]?.properties;
  if(!entry||typeof entry.edition!=='string'||!entry.edition||typeof entry.original_metadata!=='string')throw Error('Edição alterada durante a leitura: metadados ausentes');
  const features=[],seen=new Set();
  for(let offset=0;offset<expected;){
   const page=offset===0?firstPage:await request(query(dataset,offset,100+generation%10));
   if(page.type!=='FeatureCollection'||!Array.isArray(page.features)||Number(page.numberMatched)!==expected||!page.features.length)throw Error('Edição geográfica incompleta');
   for(const feature of page.features){
    const p=feature.properties;if(p.edition!==entry.edition||p.original_metadata!==entry.original_metadata||seen.has(p.source_id))throw Error('Edição alterada durante a leitura');
    seen.add(p.source_id);features.push({type:'Feature',...JSON.parse(p.original_extra),geometry:feature.geometry,properties:JSON.parse(p.original_properties)});
   }
   offset+=page.features.length;if(offset>expected)throw Error('Contagem incoerente');
  }
  return {...JSON.parse(entry.original_metadata),type:'FeatureCollection',features};
 }
 async function read(filename){try{return await readOnce(filename);}catch(error){if(!/Edição alterada|Edição geográfica incompleta/.test(error.message))throw error;catalog=null;catalogMinute=-1;generation++;return readOnce(filename);}}
 const api={has:filename=>filename.endsWith('.geojson')&&datasets.has(filename.replace(/\.geojson$/,'').replace(/-/g,'_')),read,query};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.FloodGeoServer=api;
})(globalThis);
