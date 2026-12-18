/* Read-only census source hosted by IGNISPYRO GeoServer/PostGIS. */
(function(root){
 'use strict';
 const endpoint='https://ignispyro.pt/mission-control/ogc';
 const fields=['BGRI2021','DTMNFR21','N_INDIVIDUOS','N_INDIVIDUOS_0_14','N_INDIVIDUOS_65_OU_MAIS'];
 function query(bbox,startIndex=0,count=1000){
  if(!Array.isArray(bbox)||bbox.length!==4||!bbox.every(Number.isFinite)||bbox[0]>=bbox[2]||bbox[1]>=bbox[3]||bbox.some(x=>Math.abs(x)>180))throw Error('Limites BGRI inválidos');
  if(!Number.isInteger(startIndex)||startIndex<0||startIndex>50000||!Number.isInteger(count)||count<1||count>1000)throw Error('Paginação BGRI inválida');
  return new URLSearchParams({service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:'ignispyro_public:floods_bgri2021',outputFormat:'application/json',srsName:'urn:ogc:def:crs:OGC:1.3:CRS84',bbox:[...bbox,'urn:ogc:def:crs:OGC:1.3:CRS84'].join(','),count:String(count),startIndex:String(startIndex),sortBy:'BGRI2021 A'});
 }
 async function read(bbox,{fetcher=root.fetch.bind(root),pageSize=1000,retries=4,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  const all=[],seen=new Set();let offset=0,expected=null;
  for(;;){
   let response;for(let attempt=0;;attempt++){response=await fetcher(endpoint+'?'+query(bbox,offset,pageSize),{credentials:'omit',signal:AbortSignal.timeout(45000)});if(![429,502,503,504].includes(response.status)||attempt>=retries)break;const seconds=Number(response.headers?.get?.('Retry-After'));await wait(Math.min(30000,Math.max(1000,Number.isFinite(seconds)&&seconds>0?seconds*1000:5000)));}
   if(!response.ok)throw Error('BGRI GeoServer · HTTP '+response.status);
   const page=await response.json();
   if(page.type!=='FeatureCollection'||!Array.isArray(page.features))throw Error('Resposta BGRI inválida');
   const matched=page.numberMatched??page.totalFeatures;
   if(matched!==undefined&&matched!==null&&matched!=='unknown'){
    const n=Number(matched);if(!Number.isInteger(n)||n<0)throw Error('Contagem BGRI inválida');
    if(expected!==null&&expected!==n)throw Error('A edição BGRI mudou durante a consulta');expected=n;
   }
   for(const feature of page.features){
    const code=feature?.properties?.BGRI2021;
    if(typeof code!=='string'||!code||seen.has(code))throw Error('Paginação BGRI repetida ou sem identificador');
    if(!feature.geometry||!['Polygon','MultiPolygon'].includes(feature.geometry.type))throw Error('Geometria censitária indisponível; estimativa não publicada');
    seen.add(code);all.push(feature);
   }
   offset+=page.features.length;
   if(expected!==null&&offset>expected)throw Error('Contagem BGRI inconsistente');
   if(!page.features.length||page.features.length<pageSize||(expected!==null&&offset===expected))break;
   if(offset>=50000)throw Error('Área demasiado extensa para análise no navegador');
  }
  if(expected!==null&&all.length!==expected)throw Error('Consulta BGRI incompleta');
  return all;
 }
 const api={endpoint,fields,query,read};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.FloodBgri=api;
})(globalThis);
