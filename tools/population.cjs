const fs=require('node:fs/promises');
const base='https://ignispyro.pt/mission-control/ogc';
const fields=['BGRI2021','DTMNFR21','N_INDIVIDUOS','N_INDIVIDUOS_0_14','N_INDIVIDUOS_65_OU_MAIS'];
(async()=>{
 const groups=new Map(),seen=new Set();let offset=0,expected=null;
 for(;;){
  const query=new URLSearchParams({service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:'ignispyro_public:floods_bgri2021',outputFormat:'application/json',propertyName:fields.join(','),sortBy:'BGRI2021 A',count:'1000',startIndex:String(offset)});
  const response=await fetch(base+'?'+query,{headers:{'User-Agent':'IGNISPYRO-Floods/1.0 (+https://ignispyro.pt)'},signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw Error('Census WFS HTTP '+response.status);const page=await response.json();
  if(page.type!=='FeatureCollection'||!Array.isArray(page.features))throw Error('Invalid census response');
  const matched=Number(page.numberMatched??page.totalFeatures);if(!Number.isInteger(matched)||matched!==210170||(expected!==null&&expected!==matched))throw Error('Incomplete or changing census edition');expected=matched;
  for(const feature of page.features){
   const p=feature.properties,code=p.BGRI2021,parish=p.DTMNFR21;
   if(typeof code!=='string'||seen.has(code)||typeof parish!=='string'||!/^\d{6}$/.test(parish))throw Error('Repeated or invalid census unit');seen.add(code);
   const row=groups.get(parish)||{DTMNFR21:parish,residents:0,children:0,elderly:0};
   for(const [field,total] of [['N_INDIVIDUOS','residents'],['N_INDIVIDUOS_0_14','children'],['N_INDIVIDUOS_65_OU_MAIS','elderly']]){if(!Number.isInteger(p[field])||p[field]<0)throw Error('Missing census count');row[total]+=p[field];}
   groups.set(parish,row);
  }
  offset+=page.features.length;if(offset===expected)break;if(!page.features.length||offset>expected)throw Error('Truncated census response');
 }
 const rows=[...groups.values()].sort((a,b)=>a.DTMNFR21.localeCompare(b.DTMNFR21));const totals=rows.reduce((s,row)=>s.map((v,i)=>v+row[['residents','children','elderly'][i]]),[0,0,0]);
 if(rows.length!==3092||JSON.stringify(totals)!=='[10343066,1331188,2423639]')throw Error('Census totals differ from the verified complete source');
 const current=JSON.parse(await fs.readFile('dist/data/bgri-population.json','utf8'));
 const output={...current,source:base,source_layer:'ignispyro_public:floods_bgri2021',original_source:'INE BGRI2021; preserved source copy; served by IGNISPYRO GeoServer/PostGIS',retrieved_at:new Date().toISOString(),year:2021,geography:2021,total:totals[0],source_subsections:seen.size,rows};
 const temporary='dist/data/bgri-population.json.pending';await fs.writeFile(temporary,JSON.stringify(output));await fs.rename(temporary,'dist/data/bgri-population.json');console.log(JSON.stringify({source:base,parishes:rows.length,subsections:seen.size,totals}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
