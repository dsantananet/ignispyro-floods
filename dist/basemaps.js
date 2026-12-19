'use strict';
/* Basemap selector: streets, mainland DGT orthophoto, topographic, light. Choice is remembered per browser. */
(function(){
 const CARTO_ATTR='© OpenStreetMap contributors';
 const SOURCES={
  military:{tiles:['https://ignispyro.pt/mission-control/ogc/wmts?SERVICE=WMTS&VERSION=1.0.0&REQUEST=GetTile&LAYER=ignispyro_public%3Acarta_militar&STYLE=&TILEMATRIXSET=EPSG%3A900913&TILEMATRIX=EPSG%3A900913%3A{z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png'],attribution:'Carta Militar · arquivo NAS · cache 22/05/2019',bounds:[-13.91,36.22,-1.72,42.86],maxzoom:16},
  imagery:{tiles:['https://geo.dgterritorio.gov.pt/wms/ortos2025?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=Ortos2025-RGB&STYLES=&FORMAT=image/jpeg&SRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox-epsg-3857}'],attribution:'Fonte: <a href="https://snig.dgterritorio.gov.pt/rndg/srv/api/records/96d83932-f957-40d6-a2ea-3a25751c4b2d">DGT · Ortofoto 2025</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>',bounds:[-9.60,36.85,-6.05,42.2],maxzoom:19},
  topo:{tiles:['https://tile.opentopomap.org/{z}/{x}/{y}.png'],attribution:'Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, SRTM · Map style © <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>)',maxzoom:17},
  light:{tiles:['https://a.tile.openstreetmap.org/{z}/{x}/{y}.png'],attribution:CARTO_ATTR,maxzoom:19},
 };
 // layers shown per option ('base' = OpenStreetMap, always present in the style)
 const OPTIONS=[['military','Carta Militar (cache 2019)',['base','bm-military']],['osm','Mapa',['base']],['imagery','Ortofoto DGT 2025 (Continente)',['base','bm-imagery']],['topo','Topográfico',['bm-topo']],['light','Claro',['bm-light']]];
 const ALL=['base','bm-military','bm-imagery','bm-topo','bm-light'];
 let current='osm';
 try{const stored=localStorage.getItem('floods-basemap');const saved=stored==='hybrid'?'imagery':stored;if(OPTIONS.some(o=>o[0]===saved))current=saved;}catch(e){}
 function apply(id){
  const opt=OPTIONS.find(o=>o[0]===id);if(!opt||!map?.getLayer('base'))return;current=id;
  for(const l of ALL)if(map.getLayer(l))map.setLayoutProperty(l,'visibility',opt[2].includes(l)?'visible':'none');
  document.querySelectorAll('.bm-switch button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===id)));
  try{localStorage.setItem('floods-basemap',id);}catch(e){}
 }
 function setup(){
  const first=map.getStyle().layers.find(l=>l.id!=='base')?.id;
  for(const k of ['military','imagery','topo','light'])map.addSource('bm-'+k,{type:'raster',tileSize:256,...SOURCES[k]});
  for(const k of ['military','imagery','topo','light'])map.addLayer({id:'bm-'+k,type:'raster',source:'bm-'+k,layout:{visibility:'none'},...(k==='light'?{paint:{'raster-saturation':-1,'raster-brightness-min':0.55}}:{})},first);
  const box=document.createElement('div');box.className='bm-switch';box.setAttribute('role','group');box.setAttribute('aria-label','Mapa base');
  box.innerHTML=OPTIONS.map(o=>'<button type="button" data-id="'+o[0]+'" aria-pressed="false">'+o[1]+'</button>').join('');
  box.addEventListener('click',e=>{const b=e.target.closest('button');if(b)apply(b.dataset.id);});
  document.querySelector('.map-region').append(box);apply(current);
 }
 const wait=setInterval(()=>{if(typeof map!=='undefined'&&map?.getLayer?.('parishes-fill')){clearInterval(wait);setup();}},250);
})();
