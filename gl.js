// AwareBC vector maps (by Josh Singer). MapLibre GL draws inside the Leaflet map:
//  - On road ▸ Map style: Satellite, Liberty or Dark (OpenFreeMap vector tiles)
//  - Upright labels on every map: OpenFreeMap road names + Esri place labels (stay readable when the map turns)
//  - Off road ▸ 3D hillshade: AWS Terrain Tiles (elevation-tiles-prod) shaded live
//  - Offline: a .pmtiles vector archive (Protomaps format) saved in IndexedDB by the offline-area download
// If anything here can't start (no WebGL, library missing), the map keeps working exactly as before.
(function boot(){
  var A=window.__AW; if(!A||!A.map||!window.L){ setTimeout(boot,300); return }
  var map=A.map, ML=window.maplibregl, PM=window.pmtiles;
  var OFM='https://tiles.openfreemap.org/', ESRIV='https://basemaps.arcgis.com/arcgis/rest/services/World_Basemap_v2/VectorTileServer/';
  var DEM='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  function ls(k,v){ try{ if(v===undefined) return localStorage.getItem(k); if(v===null) localStorage.removeItem(k); else localStorage.setItem(k,v) }catch(e){ return null } }

  // ---------- saved .pmtiles archive (IndexedDB) ----------
  var arch=null, archM=null, ARCH=[]; // home area ('bc') and the last saved route ('route')
  function db(){ return new Promise(function(ok,no){ try{ var r=indexedDB.open('awarebc-pm',1); r.onupgradeneeded=function(){ r.result.createObjectStore('a') }; r.onsuccess=function(){ ok(r.result) }; r.onerror=function(){ no(r.error) } }catch(e){ no(e) } }) }
  function idb(mode,fn){ return db().then(function(d){ return new Promise(function(ok,no){ var t=d.transaction('a',mode), s=t.objectStore('a'), q=fn(s); t.oncomplete=function(){ ok(q&&q.result) }; t.onerror=function(){ no(t.error) } }) }) }
  function one(k){ return idb('readonly',function(s){ return s.get(k) }).then(function(v){ if(!v||!v.blob||!PM) return null; var bl=v.blob;
      return {m:v.meta,pm:new PM.PMTiles({getKey:function(){ return 'awarebc-'+k+'-'+(v.meta&&v.meta.at||0) },getBytes:function(o,l){ return bl.slice(o,o+l).arrayBuffer().then(function(d){ return {data:d} }) }})} }).catch(function(){ return null }) }
  function openArch(){ return Promise.all([one('bc'),one('route'),one('r0'),one('r1'),one('r2')]).then(function(r){ ARCH=r.filter(Boolean); arch=ARCH.length?ARCH[0].pm:null; archM=r[0]?r[0].m:null }) }
  function tx(lon,z){ return Math.floor((lon+180)/360*Math.pow(2,z)) }
  function ty(lat,z){ var r=lat*Math.PI/180; return Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*Math.pow(2,z)) }
  function covers(m,z,x,y){ if(!m||z<m.z0||z>m.z1) return false; return x>=tx(m.w,z)&&x<=tx(m.e,z)&&y>=ty(m.n,z)&&y<=ty(m.s,z) }
  function inArch(z,x,y){ return ARCH.some(function(a){ return covers(a.m,z,x,y) }) }
  function getArch(z,x,y,sig){ var L2=ARCH.filter(function(a){ return covers(a.m,z,x,y) }), i=0;
    function nx(){ if(i>=L2.length) return Promise.resolve(null); return L2[i++].pm.getZxy(z,x,y,sig).then(function(t){ return t&&t.data?t:nx() },nx) } return nx() }

  // PMTiles v3 writer: Hilbert tile ids, varint directories, leaf directories, no compression
  function tid(z,x,y){ var acc=(Math.pow(4,z)-1)/3, d=0, s, rx, ry, t; for(s=Math.pow(2,z)/2;s>=1;s/=2){ rx=(x&s)>0?1:0; ry=(y&s)>0?1:0; d+=s*s*((3*rx)^ry); if(ry===0){ if(rx===1){ x=s-1-x; y=s-1-y } t=x; x=y; y=t } } return acc+d }
  function vput(a,n){ while(n>=128){ a.push((n%128)|128); n=Math.floor(n/128) } a.push(n) }
  function dir(es){ var a=[], i; vput(a,es.length); var last=0; for(i=0;i<es.length;i++){ vput(a,es[i].id-last); last=es[i].id } for(i=0;i<es.length;i++) vput(a,es[i].run);
    for(i=0;i<es.length;i++) vput(a,es[i].len); for(i=0;i<es.length;i++){ if(i>0&&es[i].off===es[i-1].off+es[i-1].len) vput(a,0); else vput(a,es[i].off+1) } return new Uint8Array(a) }
  function u64(v,o,n){ for(var i=0;i<8;i++){ v.setUint8(o+i,n%256); n=Math.floor(n/256) } }
  function pack(list,meta){ // list: [{z,x,y,blob}] → Blob (.pmtiles)
    list.forEach(function(t){ t.id=tid(t.z,t.x,t.y) }); list.sort(function(a,b){ return a.id-b.id });
    var es=[], off=0; list.forEach(function(t){ es.push({id:t.id,off:off,len:t.blob.size,run:1}); off+=t.blob.size });
    var root, leaves=[], leafLen=0, LEAF=4096;
    if(dir(es).length<=16000) root=dir(es);
    else { var re=[]; for(var i=0;i<es.length;i+=LEAF){ var d=dir(es.slice(i,i+LEAF)); re.push({id:es[i].id,off:leafLen,len:d.length,run:0}); leaves.push(d); leafLen+=d.length } root=dir(re) }
    var md=new TextEncoder().encode(JSON.stringify({name:'AwareBC offline streets',attribution:'© OpenFreeMap © OpenMapTiles © OpenStreetMap contributors',vector_layers:meta.layers||[]}));
    var H=new ArrayBuffer(127), v=new DataView(H), p=127; 'PMTiles'.split('').forEach(function(c,i){ v.setUint8(i,c.charCodeAt(0)) }); v.setUint8(7,3);
    u64(v,8,p); u64(v,16,root.length); p+=root.length; u64(v,24,p); u64(v,32,md.length); p+=md.length; u64(v,40,p); u64(v,48,leafLen); p+=leafLen; u64(v,56,p); u64(v,64,off);
    u64(v,72,es.length); u64(v,80,es.length); u64(v,88,es.length); v.setUint8(96,1); v.setUint8(97,1); v.setUint8(98,1); v.setUint8(99,1); v.setUint8(100,meta.z0); v.setUint8(101,meta.z1);
    v.setInt32(102,Math.round(meta.w*1e7),true); v.setInt32(106,Math.round(meta.s*1e7),true); v.setInt32(110,Math.round(meta.e*1e7),true); v.setInt32(114,Math.round(meta.n*1e7),true);
    v.setUint8(118,meta.z0); v.setInt32(119,Math.round((meta.w+meta.e)/2*1e7),true); v.setInt32(123,Math.round((meta.s+meta.n)/2*1e7),true);
    return new Blob([H,root,md].concat(leaves,list.map(function(t){ return t.blob })),{type:'application/vnd.pmtiles'}) }

  // OpenFreeMap tile address (changes with each weekly build), saved so it also works offline
  var J={}; function getJ(u){ if(!J[u]) J[u]=fetch(u).then(function(r){ if(!r.ok) throw new Error(u); return r.json() }).catch(function(e){ delete J[u]; throw e }); return J[u] }
  function tpl(){ return getJ(OFM+'planet').then(function(j){ var t=j&&j.tiles&&j.tiles[0]; if(!t) throw 0; ls('aw-ofm-tpl',t); return t }).catch(function(){ var t=ls('aw-ofm-tpl'); if(t) return t; throw new Error('no tile address') }) }
  tpl().catch(function(){});
  window.__pm={ tpl:function(){ return ls('aw-ofm-tpl') },
    extras:function(){ return [OFM+'planet',OFM+'styles/liberty',OFM+'styles/dark'].concat(['Noto Sans Regular','Noto Sans Bold','Noto Sans Italic'].reduce(function(o,f){ return o.concat(['0-255','256-511','8192-8447'].map(function(r){ return OFM+'fonts/'+encodeURIComponent(f)+'/'+r+'.pbf' })) },[])) },
    save:function(list,meta,key){ var b=pack(list,meta); return idb('readwrite',function(s){ return s.put({blob:b,meta:{w:meta.w,s:meta.s,e:meta.e,n:meta.n,z0:meta.z0,z1:meta.z1,at:Date.now(),bytes:b.size}},key||'bc') }).then(openArch).then(function(){ return b.size }) },
    clear:function(){ return idb('readwrite',function(s){ return s.delete('bc') }).then(function(){ arch=null; archM=null }) },
    info:function(){ return archM }, _pack:pack, _tid:tid };
  openArch();
  if(!ML) return; // no MapLibre: picture maps and labels stay as they were

  // tiles come from the saved archive first, then the network
  try{ ML.addProtocol('ofm',function(p,ac){ var m=/^ofm:\/\/(\d+)\/(\d+)\/(\d+)/.exec(p.url); if(!m) return Promise.reject(new Error('bad tile')); var z=+m[1], x=+m[2], y=+m[3];
    function net(){ return tpl().then(function(t){ return fetch(t.replace('{z}',z).replace('{x}',x).replace('{y}',y),{signal:ac&&ac.signal}) }).then(function(r){ if(!r.ok) throw new Error('tile '+r.status); return r.arrayBuffer() }).then(function(d){ return {data:d} }) }
    if(ARCH.length&&inArch(z,x,y)) return getArch(z,x,y,ac&&ac.signal).then(function(t){ return t&&t.data?{data:t.data}:net() },net);
    return net() }) }catch(e){ return }

  // ---------- settings ----------
  var NEWL=ls('aw-look')==='new'; /* New map look (preview): cleaner labels, soft 3D hills on satellite */
  var style=ls('aw-style')||'sat', hill=ls('aw-hill')==='1', labOn=ls('aw-gllab')!=='0', dead=false;
  // phones with 4 GB or less: lighter drawing (fewer helpers, sharp-enough canvas, smaller tile memory)
  var LOW=window.__awLow!=null?!!window.__awLow:(navigator.deviceMemory||4)<=4; try{ if(LOW){ if(ML.setWorkerCount) ML.setWorkerCount(2); else ML.workerCount=2 } }catch(e){}
  // after a crash with 3D hills on, hills start switched off (turn back on in Off road layers)
  try{ var cl=JSON.parse(localStorage.getItem('aw-crash')||'[]')[0]; if(hill&&cl&&cl.k==='Closed unexpectedly'&&Date.now()-cl.t<180000&&cl.s&&/\|true\|/.test(cl.s.gl||'')){ hill=false; ls('aw-hill','0'); window.__glNote='3D hills were switched off to keep the map steady. Turn them back on in Off-road layers.' } }catch(e){}
  function baseKey(){ var b=document.querySelector('.seg button[aria-pressed=true]'); return b?b.getAttribute('data-b'):'sat' }
  var neon=ls('aw-neon')==='1'; // Off-road "Neon topo" theme: charcoal relief, white labels, glowing red trails
  function night(){ var m=document.getElementById('map'); return !!(m&&m.classList.contains('night')) }
  function want(){ var k=baseKey(); if(night()&&!dead){ if(k==='sat') return {kind:'aurora',hill:false,lab:true,poi:inBC()&&ls('aw-ovt')!=='0',nt:1}; if(k==='fsr') return {kind:'neon',hill:!LOW,lab:true,poi:false,nt:1} } /* Night: dark teal maps (Aurora) */ if(k==='fsr'&&neon) return {kind:'neon',hill:!LOW,lab:true,poi:false}; /* terrain shading uses a lot of graphics memory: off on older phones */ var vec=k==='sat'&&style!=='sat'; return {kind:vec?style:'sat',hill:(k==='fsr'&&hill||NEWL)&&!LOW,lab:vec||labOn,poi:k==='sat'&&inBC()&&ls('aw-ovt')!=='0'} } // businesses only on On road, in BC (older phones too, lighter: see ovtLayers)
  function inBC(){ var c=map.getCenter(); return c.lat>48.2&&c.lat<60.1&&c.lng>-139.5&&c.lng<-114 }

  // ---------- the GL map lives in its own pane, held upright and screen-sized while Leaflet moves and turns ----------
  var pane=map.createPane('glmap',map._rotatePane||map.getPane('mapPane')); pane.style.zIndex=250; pane.style.pointerEvents='none';
  var box=document.createElement('div'); box.style.cssText='position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;display:none'; pane.appendChild(box);
  var gl=null, anim=false, curKey='', loaded=false, attr='';
  function size(){ var s=map.getSize(); box.style.width=s.x+'px'; box.style.height=s.y+'px'; return s }
  function place(){ var p=map.containerPointToLayerPoint([0,0]), b=map.getBearing?map.getBearing():0; box.style.transform='translate3d('+p.x+'px,'+p.y+'px,0) rotate('+(-b)+'deg)' }
  function cam(){ var s=map.getSize(), c=map.containerPointToLatLng([s.x/2,s.y/2]); return {center:[c.lng,c.lat],zoom:Math.max(0,map.getZoom()-1),bearing:-(map.getBearing?map.getBearing():0)} }
  // Older phone mode: the labels & roads layer rests while you drag or pinch, then redraws once when you stop (smoother panning)
  var rest=false, restT=null;
  function pause(){ if(!LOW||!gl||box.style.display==='none') return; rest=true; clearTimeout(restT); box.style.visibility='hidden' }
  function wake(){ if(!rest) return; rest=false; sync(); clearTimeout(restT); restT=setTimeout(function(){ box.style.visibility='' },120) }
  map.on('dragstart',pause); map.on('moveend',function(){ if(rest&&!map._animatingZoom) wake() });
  map.on('zoomstart',function(){ if(LOW&&!follow0()) pause() });
  function follow0(){ var b=document.getElementById('locate'); return !!(b&&b.classList.contains('follow')) }
  function sync(){ if(!gl||anim||rest||box.style.display==='none') return; place(); try{ gl.jumpTo(cam()) }catch(e){} }
  map.on('move zoom rotate viewreset',sync);
  map.on('resize',function(){ if(!gl) return; size(); try{ gl.resize() }catch(e){} sync() });
  map.on('zoomanim',function(e){ if(!gl||rest||box.style.display==='none') return; anim=true; try{ gl.easeTo({center:[e.center.lng,e.center.lat],zoom:Math.max(0,e.zoom-1),bearing:-(map.getBearing?map.getBearing():0),duration:250,easing:function(t){ return 1-Math.pow(1-t,3) }}) }catch(x){} });
  map.on('zoomend',function(){ anim=false; if(rest) wake(); else sync() });

  // ---------- styles ----------
  var WHITE={'text-color':'#ffffff','text-halo-color':'rgba(0,0,0,0.85)','text-halo-width':1.5,'text-halo-blur':0};
  function font(f){ var s=JSON.stringify(f||''); return [/bold|black|heavy|semibold/i.test(s)?'Noto Sans Bold':/italic/i.test(s)?'Noto Sans Italic':'Noto Sans Regular'] }
  function ofmSrc(st){ var s=st.sources&&st.sources.openmaptiles; if(s){ delete s.url; s.tiles=['ofm://{z}/{x}/{y}']; s.minzoom=0; s.maxzoom=14; s.attribution='© OpenFreeMap © OpenMapTiles © OpenStreetMap' } return st }
  function hillL(){ if(NEWL) return {id:'aw-hill',type:'hillshade',source:'aw-dem',paint:{'hillshade-exaggeration':0.38,'hillshade-shadow-color':'rgba(10,14,24,0.5)','hillshade-highlight-color':'rgba(255,248,235,0.16)','hillshade-accent-color':'rgba(0,0,0,0.25)','hillshade-illumination-anchor':'map'}}; return {id:'aw-hill',type:'hillshade',source:'aw-dem',paint:{'hillshade-exaggeration':0.6,'hillshade-shadow-color':'rgba(0,0,0,0.6)','hillshade-highlight-color':'rgba(255,255,255,0.22)','hillshade-accent-color':'rgba(0,0,0,0.35)','hillshade-illumination-anchor':'map'}} }
  function addHill(st){ st.sources['aw-dem']={type:'raster-dem',tiles:[DEM],encoding:'terrarium',tileSize:256,maxzoom:LOW?11:14,attribution:'Terrain: AWS Terrain Tiles (Mapzen)'};
    var i=st.layers.findIndex(function(l){ return l.type==='symbol' }); st.layers.splice(i<0?st.layers.length:i,0,hillL()); return st }
  function esriLabels(){ return getJ(ESRIV+'resources/styles/root.json').then(function(r){ var out=[];
      (r.layers||[]).forEach(function(l){ if(l.type!=='symbol'||/^(Road|Railroad|Ferry|Trail|Exit|Building)/i.test(l['source-layer']||'')) return;
        var lay={}, k; for(k in (l.layout||{})) if(k.indexOf('icon-')!==0) lay[k]=l.layout[k]; if(!lay['text-field']) return; lay['text-font']=font(lay['text-font']);
        var wat=/water|marine|ocean|river|lake|stream|bay|sea/i.test(l['source-layer']||''), pt={}; for(k in WHITE) pt[k]=WHITE[k]; if(wat) pt['text-color']='#bfe9ff';
        var o={id:'esri-'+l.id,type:'symbol',source:'esri','source-layer':l['source-layer'],layout:lay,paint:pt}; if(l.filter) o.filter=l.filter; if(l.minzoom!=null) o.minzoom=l.minzoom; if(l.maxzoom!=null) o.maxzoom=l.maxzoom; out.push(o) });
      return out }) }
  // Overture Maps places (88 million, monthly, with phone numbers and closed-business status), read straight from its free map file
  var OVR=null; function ovt(){ if(OVR) return OVR; var fb='2026-10-21.0';
    OVR=fetch('https://awarebc.aware-bc.workers.dev/?overture=1').then(function(r){ return r.json() }).then(function(j){ return j&&/^\d{4}-\d\d-\d\d\.\d+$/.test(j.release)?j.release:fb }).catch(function(){ return fb })
      .then(function(rel){ ls('aw-ovt-rel',rel); var u='https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/'+rel+'/places.pmtiles';
        // read the file's own description first: its layer and name field (and proof it can be reached from the phone)
        return new PM.PMTiles(u).getMetadata().then(function(m){ var V=(m&&m.vector_layers||[])[0]; if(!V||!V.id) throw 0; var fl=V.fields||{}, nf=['@name','name','names.primary','names'].filter(function(k){ return k in fl })[0]||'@name'; return {u:u,layer:V.id,nf:nf} }) })
      .then(function(o){ if(o) ovLyr=o.layer; return o }).catch(function(){ OVR=null; return null }); return OVR }
  var ovLyr=null;
  try{ if(PM&&PM.Protocol){ var pmp=new PM.Protocol(); ML.addProtocol('pmtiles',pmp.tile) } }catch(e){}
  // only places Overture is fairly sure about (its confidence score), and not closed
  var OPEN=['!',['in',['coalesce',['get','operating_status'],'open'],['literal',['permanently_closed','temporarily_closed','closed']]]];
  var CATS=['downcase',['to-string',['coalesce',['get','basic_category'],['get','categories.primary'],['get','categories'],['get','@category'],'']]];
  function NAMEX(o){ return o.nf==='names'?'':['downcase',['to-string',['coalesce',['get',o.nf],'']]] }
  var FUELB=['canco','petro-can','petro can','petrocan','co-op gas','super save gas','petro-pass','fas gas','gas bar',' esso ',' shell ','chevron',' husky ','centex','pioneer gas','domo gas',' mobil ','cardlock','card lock','truck stop','gas station'];
  function GAS(o){ var n=NAMEX(o), a=['any',['in','fuel',CATS],['in','gas_station',CATS]]; if(n){ FUELB.forEach(function(b){ a.push(['in',b,['concat',' ',n,' ']]) }) } return a }
  function HOSP(o){ var n=NAMEX(o), a=['any',['in','hospital',CATS]]; if(n) a.push(['in','hospital',n]); var NOT=['!',['any',['in','animal',CATS],['in','veterin',CATS]].concat(n?[['in','animal',n],['in','veterin',n],['in','pet ',n]]:[])]; return ['all',a,NOT] }
  function KEYP(o){ return ['any',GAS(o),HOSP(o)] }
  var CLOSED=['all',['!',['in',['coalesce',['get','operating_status'],'open'],['literal',['permanently_closed','temporarily_closed','closed']]]],['>=',['to-number',['coalesce',['get','confidence'],1],1],0.75]];
  // 3D business pins by kind (bizpins.js draws them when the map first needs one)
  var BK=[['fast',['fast_food','burger','pizza']],['cafe',['cafe','coffee','bakery','donut']],['tire',['tyre','tire']],['auto',['car_parts','car_repair','auto']],['gas',['fuel','gas_station']],
    ['groc',['grocery','supermarket','convenience']],['rest',['restaurant']],['motel',['hotel','motel','lodging','hostel','guest_house']],['pharm',['pharmacy','chemist']],['bank',['bank','atm']],
    ['bar',['pub','beer','alcohol','liquor','|bar']],['hard',['hardware','doityourself']],['doc',['doctor','clinic','dentist','hospital']]];
  function bizIcon(str){ var c=['case']; BK.forEach(function(k){ c.push(['any'].concat(k[1].map(function(w){ return ['in',w,str] }))); c.push('bz-'+k[0]) }); c.push('bz-shop'); return c }
  var BIZL={'icon-anchor':'center','icon-size':.85,'icon-allow-overlap':false,'text-font':['Noto Sans Regular'],'text-size':11,'text-anchor':'top','text-offset':[0,0.15],'text-max-width':8,'text-optional':true,'text-padding':4};
  function ovtLayers(o){ var u=o.u, lyr=o.layer, nm=o.nf==='names'?'':['get',o.nf]; /* names stored as text blobs: dots only, the name shows on tap */ return {src:{type:'vector',url:'pmtiles://'+u,attribution:'Places © Overture Maps Foundation'},layers:[
      {id:'aw-ovt-pin',type:'symbol',source:'ovt','source-layer':lyr,minzoom:LOW?15:14.5,filter:['all',CLOSED,['!',KEYP(o)]],layout:L.extend({'icon-image':bizIcon(CATS)},BIZL),paint:{}},
      /* gas stations and hospitals: always shown (never hidden behind other pins), found by type or by fuel brand name, a little less strict on Overture's score */
      {id:'aw-ovt-key',type:'symbol',source:'ovt','source-layer':lyr,minzoom:13,filter:['all',OPEN,['>=',['to-number',['coalesce',['get','confidence'],1],1],0.35],KEYP(o)],layout:L.extend({},BIZL,{'icon-image':['case',HOSP(o),'bz-doc','bz-gas'],'icon-allow-overlap':true,'symbol-sort-key':0}),paint:{}},
      {id:'aw-ovt-lab',type:'symbol',source:'ovt','source-layer':lyr,minzoom:LOW?16:15,filter:CLOSED,layout:{'text-field':['coalesce',['to-string',nm],''],'text-font':['Noto Sans Regular'],'text-size':11,'text-offset':[0,0.9],'text-anchor':'top','text-max-width':8,'text-optional':true,'text-padding':4},paint:WHITE}]} }
  function neonStyle(nt){ return getJ(OFM+'styles/liberty').then(function(s0){ var s=ofmSrc(JSON.parse(JSON.stringify(s0)));
      var st={version:8,glyphs:s.glyphs,sources:{openmaptiles:s.sources.openmaptiles,'aw-dem':{type:'raster-dem',tiles:[DEM],encoding:'terrarium',tileSize:256,maxzoom:LOW?11:14,attribution:'Terrain: AWS Terrain Tiles (Mapzen)'}},
        layers:[{id:'nn-bg',type:'background',paint:{'background-color':nt?'#11191c':'#15171a'}},

          {id:'nn-water',type:'fill',source:'openmaptiles','source-layer':'water',paint:{'fill-color':nt?'#0b2030':'#0f1a22','fill-opacity':0.9}},
          {id:'nn-river',type:'line',source:'openmaptiles','source-layer':'waterway',paint:{'line-color':'#2b4656','line-width':['interpolate',['linear'],['zoom'],8,0.4,14,1.6]}},
          {id:'nn-road',type:'line',source:'openmaptiles','source-layer':'transportation',filter:['in',['get','class'],['literal',['motorway','trunk','primary','secondary','tertiary','minor','service']]],paint:{'line-color':'#6b7078','line-opacity':0.55,'line-width':['interpolate',['linear'],['zoom'],8,0.4,15,1.8]}}]};
      if(LOW) delete st.sources['aw-dem']; else st.layers.splice(1,0,{id:'nn-hill',type:'hillshade',source:'aw-dem',paint:{'hillshade-exaggeration':0.85,'hillshade-shadow-color':'#050607','hillshade-accent-color':nt?'#0f3a35':'#2a1016','hillshade-highlight-color':nt?'#4a6b68':'#5d626a','hillshade-illumination-direction':315}});
      s.layers.forEach(function(l){ var sl=l['source-layer']; if(l.type!=='symbol'||!/^(place|water_name|mountain_peak|transportation_name)$/.test(sl||'')) return; var o=JSON.parse(JSON.stringify(l)), p=o.paint||{};
        p['text-color']=sl==='water_name'?'#7fa6bd':'#e6e8ec'; p['text-halo-color']='rgba(0,0,0,0.9)'; p['text-halo-width']=1.3; if(o.layout){ delete o.layout['icon-image'] } o.paint=p; st.layers.push(o) });
      if(s.sprite) st.sprite=s.sprite; return st }) }
  /* Aurora (night, On-road): OpenFreeMap's Liberty street map recoloured dark teal: charcoal land, deep blue water, dark green parks,
     roads brighter by size, soft light labels with dark halos. Business pins and gas/hospitals stay on top. */
  var AU={bg:'#11191c',land:'#141e22',park:'#10251c',wood:'#0f2119',water:'#0b2030',river:'#12364d',bld:'#1b262c',minor:'#22303a',mid:'#2b3a43',major:'#33454f',casing:'#070b0d',rail:'#263238',bound:'#2e4a52',txt:'#dfe9e7',road:'#9fb3b8',wtxt:'#5f9fb0',halo:'#0a1013'};
  function auroraStyle(w){ return getJ(OFM+'styles/liberty').then(function(s0){ var st=ofmSrc(JSON.parse(JSON.stringify(s0)));
      st.layers=st.layers.filter(function(l){ return l.type!=='fill-extrusion'&&l.type!=='hillshade' }).map(function(l){ var sl=l['source-layer']||'', id=l.id||'', p=l.paint=l.paint||{};
        if(l.type==='background'){ p['background-color']=AU.bg; return l }
        if(l.type==='fill'){ p['fill-color']=sl==='water'?AU.water:sl==='building'?AU.bld:/wood|forest/.test(id)?AU.wood:/park|grass|landcover|green|cemetery|pitch/.test(id+sl)?AU.park:AU.land; delete p['fill-pattern']; p['fill-outline-color']='rgba(0,0,0,0)'; if(sl==='building') p['fill-opacity']=0.9; return l }
        if(l.type==='line'){ var c=sl==='waterway'?AU.river:sl==='boundary'?AU.bound:/rail/.test(id)?AU.rail:/casing/.test(id)?AU.casing:/motorway|trunk/.test(id)?AU.major:/primary|secondary/.test(id)?AU.mid:AU.minor; p['line-color']=c; delete p['line-pattern']; return l }
        if(l.type==='symbol'){ var wn=/water|marine|ocean|lake|river|bay/.test(sl); p['text-color']=wn?AU.wtxt:sl==='transportation_name'?AU.road:AU.txt; p['text-halo-color']=AU.halo; p['text-halo-width']=1.5; if(l.layout&&l.layout['icon-image']) p['icon-opacity']=0.85; return l }
        return l });
      if(w.ovt){ var O=ovtLayers(w.ovt); st.sources.ovt=O.src; st.layers=st.layers.concat(O.layers) }
      return st }) }
  /* New look labels: one clean style, soft dark halo, colour by kind (places white, roads light grey, water blue, peaks warm), nothing under 11 px */
  function polish(st){ if(!st||!st.layers) return st; var CO={place:'#ffffff',transportation_name:'#e6eaef',water_name:'#bfe3ff',waterway:'#bfe3ff',mountain_peak:'#f3e7d3',poi:'#ffffff',park:'#d8f0d0'};
    st.layers.forEach(function(l){ if(l.type!=='symbol'||!l.layout||!l.layout['text-field']) return; var sl=l['source-layer']||'', p=l.paint=l.paint||{}, k=/water|marine|ocean|lake|river|bay/i.test(sl)?'water_name':sl;
      p['text-color']=CO[k]||p['text-color']||'#ffffff'; p['text-halo-color']='rgba(12,14,18,0.88)'; p['text-halo-width']=1.6; p['text-halo-blur']=0.6;
      var ts=l.layout['text-size']; if(typeof ts==='number'&&ts<11) l.layout['text-size']=11;
      if(sl==='place'&&!l.layout['text-letter-spacing']) l.layout['text-letter-spacing']=0.03 }); return st }
  function build(w){ var P=build0(w); return NEWL?P.then(polish):P }
  function build0(w){
    if(w.kind==='neon') return neonStyle(w.nt);
    if(w.kind==='aurora') return auroraStyle(w);
    if(w.kind!=='sat') return getJ(OFM+'styles/'+w.kind).then(function(s){ var st=ofmSrc(JSON.parse(JSON.stringify(s))); return w.hill?addHill(st):st });
    // over the satellite picture: transparent map, upright labels (OpenFreeMap roads + Esri places), optional hillshade
    return getJ(OFM+'styles/liberty').then(function(s0){ var s=JSON.parse(JSON.stringify(s0)), st={version:8,glyphs:s.glyphs,sprite:s.sprite,sources:{},layers:[]};
      if(w.lab){ st.sources.openmaptiles=ofmSrc(s).sources.openmaptiles; }
      return (w.lab?esriLabels().catch(function(){ return null }):Promise.resolve([])).then(function(E){
        if(w.lab){ s.layers.forEach(function(l){ if(l.type!=='symbol') return; var sl=l['source-layer']; if(sl!=='transportation_name'&&!(E===null&&/^(place|water_name|mountain_peak)$/.test(sl||''))) return; // road names, businesses and places
            var o=JSON.parse(JSON.stringify(l)), p=o.paint||{}; if(!(o.layout&&o.layout['icon-image'])||sl==='poi'){ for(var k in WHITE) p[k]=WHITE[k] } o.paint=p; st.layers.push(o) });
          if(E&&E.length){ st.sources.esri={type:'vector',tiles:[ESRIV+'tile/{z}/{y}/{x}.pbf'],maxzoom:14,attribution:'Labels © Esri'}; st.layers=st.layers.concat(E) } }
        if(w.lab&&w.poi&&!w.ovt) st.layers.push({id:'aw-biz-osm',type:'symbol',source:'openmaptiles','source-layer':'poi',minzoom:14.5,filter:['has','name'],layout:L.extend({'icon-image':bizIcon(['downcase',['concat','|',['coalesce',['get','class'],''],'|',['coalesce',['get','subclass'],'']]]),'text-field':['coalesce',['get','name:en'],['get','name']]},BIZL),paint:WHITE});
        if(w.hill) addHill(st); if(w.ovt){ var O=ovtLayers(w.ovt); st.sources.ovt=O.src; st.layers=st.layers.concat(O.layers) } return st }) }) }

  // ---------- switching ----------
  function rasterLabels(show){ var b=A.base&&A.base(); if(!b) return; window.__glLab=!show; [b[1],b[2]].forEach(function(l){ if(!l) return; if(l.setOpacity) l.setOpacity(show?1:0); if(!show&&map.hasLayer(l)) map.removeLayer(l); if(show&&!map.hasLayer(l)&&b[0]&&map.hasLayer(b[0])) l.addTo(map) }); /* hidden label pictures stop downloading */ if(window.__navNamesChk) window.__navNamesChk() }
  function leafletBase(show){ var b=A.base&&A.base(); if(!b) return; b.forEach(function(l){ if(show&&!map.hasLayer(l)) l.addTo(map); if(!show&&map.hasLayer(l)) map.removeLayer(l) }) }
  function setAttr(t){ var c=map.attributionControl; if(!c||t===attr) return; if(attr) c.removeAttribution(attr); attr=t; if(t) c.addAttribution(t) }
  function off(){ box.style.display='none'; curKey=''; leafletBase(true); rasterLabels(true); setAttr(''); map.eachLayer(function(l){ if(l.setOpacity&&l.options&&/Offline map/.test(l.options.attribution||'')) l.setOpacity(1) }) }
  var seq=0;
  function apply(){ if(dead) return off(); var w=want(), key=w.kind+'|'+w.hill+'|'+w.lab+'|'+w.poi+'|'+(w.nt?'n':''), my=++seq;
    if(w.kind==='sat'&&!w.lab&&!w.hill&&!w.poi){ off(); return }
    if(key===curKey){ after(w); return }
    (w.poi&&(w.kind==='sat'||w.kind==='aurora')&&PM&&PM.Protocol&&ls('aw-ovt')!=='0'?ovt().catch(function(){ return null }):Promise.resolve(null)).then(function(u){ w.ovt=u; return build(w) }).then(function(st){ if(my!==seq) return; curKey=key; loaded=false; box.style.display=''; pane.style.zIndex=w.kind==='sat'?250:150; size(); place();
      if(!gl){ try{ gl=new ML.Map(L.extend({container:box,style:st,interactive:false,attributionControl:false,fadeDuration:200,trackResize:false,renderWorldCopies:false,maxPitch:0,antialias:!LOW,pixelRatio:LOW?1:Math.min(window.devicePixelRatio||1,2),maxTileCacheSize:LOW?8:60,refreshExpiredTiles:false},cam()));
          gl.on('styleimagemissing',function(e){ if(/^bz-/.test(e.id)&&window.__biz&&!gl.hasImage(e.id)) try{ gl.addImage(e.id,window.__biz.image(e.id.slice(3)),{pixelRatio:2}) }catch(x){} });
          gl.on('load',function(){ loaded=true; after(want()) }); var idT=0; gl.on('idle',function(){ if(ovLyr&&window.__osmRedraw&&Date.now()-idT>4000){ idT=Date.now(); window.__osmRedraw() } }); gl.on('styledata',function(){ if(gl.isStyleLoaded&&gl.isStyleLoaded()){ loaded=true; after(want()) } });
          var nE=0; gl.on('error',function(e){ var m=e&&e.error&&e.error.message||''; if(window.console) console.warn('[gl]',m); if(!/tile|fetch|404|403|Failed to fetch|abort/i.test(m)&&++nE<=3&&window.__crash) window.__crash.add('Map graphics error',m) });
          gl.getCanvas().addEventListener('webglcontextlost',function(ev){ ev.preventDefault(); if(window.__crash) window.__crash.add('Map graphics stopped','WebGL context lost (phone graphics memory full). Vector map switched off for this session.'); dead=true; off(); A.say&&A.say('Vector map paused (low memory) · picture map back',3000) });
        }catch(e){ if(window.__crash) window.__crash.add('Map graphics could not start',String(e&&e.message||e)); dead=true; off(); return } }
      else { gl.setStyle(st,{diff:false}); sync(); gl.once('idle',function(){ if(my===seq&&!loaded&&gl.isStyleLoaded()){ loaded=true; after(want()) } }) } // a style with few images can finish before its last styledata event
      setTimeout(function(){ if(my===seq&&!loaded&&w.kind!=='sat'){ curKey=''; leafletBase(true) } },15000) }).catch(function(){ if(my!==seq) return; off() }) }
  function after(w){ if(!loaded||dead) return; var vec=w.kind!=='sat'; leafletBase(!vec); rasterLabels(!w.lab);
    map.eachLayer(function(l){ if(l.setOpacity&&l.options&&/Offline map/.test(l.options.attribution||'')) l.setOpacity(vec?0:1) }); // the saved picture map would cover the street map
    setAttr((vec||w.lab?'© OpenFreeMap © OpenMapTiles':'')+(w.lab&&!vec?' · Labels © Esri':'')+(w.hill?' · Terrain: AWS Terrain Tiles':'')); sync() }
  window.__glBase=function(){ setTimeout(apply,0) };
  /* Night on/off (or Auto at sunset): rebuild the map in the right style */ (function(){ var m=document.getElementById('map'), was=night(); if(m&&window.MutationObserver) new MutationObserver(function(){ var n=night(); if(n!==was){ was=n; apply() } }).observe(m,{attributes:true,attributeFilter:['class']}) })();
  // tap a business or place on the map (from the street-map data already on the phone): opens its info card
  map.on('click',function(e){ if(!gl||!loaded||dead||box.style.display==='none'||!window.__pin||baseKey()!=='sat') return; var p=e.containerPoint, F=[];
    try{ F=gl.queryRenderedFeatures([[p.x-16,p.y-16],[p.x+16,p.y+16]]).filter(function(f){ return (f.sourceLayer==='poi'&&f.properties&&f.properties.name||f.source==='ovt')&&f.geometry&&f.geometry.type==='Point' }) }catch(x){ return }
    var OV=F.filter(function(f){ return f.source==='ovt' }); if(OV.length){ var q0=OV[0].properties||{}, c0=OV[0].geometry.coordinates, nm=ovName(q0); if(nm){ window.__pin(L.latLng(c0[1],c0[0]),nm,{src:'ovt',p:q0}); return } }
    if(!F.length){ if(map.getZoom()<16||navigator.onLine===false) return; // a business whose name was hidden by other labels: ask OpenStreetMap what's right there
      var ll=e.latlng, q='[out:json][timeout:8];nwr(around:30,'+ll.lat.toFixed(6)+','+ll.lng.toFixed(6)+')[name][~"^(shop|amenity|craft|office|tourism|leisure|healthcare)$"~"."];out tags center 10;';
      fetch('https://overpass-api.de/api/interpreter?data='+encodeURIComponent(q)).then(function(r){ return r.ok?r.json():null }).then(function(j){ var best=null, bd=1e9; (j&&j.elements||[]).forEach(function(x){ var c=x.center||x, d=Math.hypot(c.lat-ll.lat,(c.lon-ll.lng)*Math.cos(ll.lat*Math.PI/180)); if(d<bd){ bd=d; best={c:c,n:x.tags.name} } });
        if(best) window.__pin(L.latLng(best.c.lat,best.c.lon),best.n) }).catch(function(){}); return }
    F.sort(function(a,b){ var A=gl.project(a.geometry.coordinates), B=gl.project(b.geometry.coordinates); return Math.hypot(A.x-p.x,A.y-p.y)-Math.hypot(B.x-p.x,B.y-p.y) });
    var c=F[0].geometry.coordinates; window.__pin(L.latLng(c[1],c[0]),F[0].properties['name:en']||F[0].properties.name) });
  function pj(v){ if(v==null) return null; if(typeof v==='object') return v; try{ return JSON.parse(v) }catch(e){ return v } }
  function ovName(q){ var n=q['@name']||q.name||q['names.primary']; if(!n){ var N=pj(q.names); n=N&&(N.primary||N.common&&N.common.en) } return n?String(n):'' }
  // compare an older OpenStreetMap place with Overture (newer): same spot, similar name
  function simil(a,b){ a=String(a||'').toLowerCase().replace(/[^a-z0-9 ]/g,''); b=String(b||'').toLowerCase().replace(/[^a-z0-9 ]/g,''); if(!a||!b) return false; return a===b||a.indexOf(b)>=0||b.indexOf(a)>=0||a.split(' ')[0]===b.split(' ')[0]&&a.split(' ')[0].length>3 }
  function near(lat,lon,name){ if(!gl||!loaded||dead||!gl.getSource||!gl.getSource('ovt')||!ovLyr) return null; var F; try{ F=gl.querySourceFeatures('ovt',{sourceLayer:ovLyr}) }catch(e){ return null } var best=null, bd=80;
    F.forEach(function(f){ var g=f.geometry; if(!g||g.type!=='Point') return; var c=g.coordinates, d=Math.hypot(c[1]-lat,(c[0]-lon)*Math.cos(lat*Math.PI/180))*111320, n=ovName(f.properties||{}); if(name&&!simil(n,name)) return; if(d<bd){ bd=d; best={n:n,p:f.properties||{},d:d,status:(f.properties||{}).operating_status||'open'} } }); return best }
  window.__ovt={ name:ovName, json:pj, near:near, ready:function(){ return !!(gl&&loaded&&gl.getSource&&gl.getSource('ovt')) } };
  window.__gl={ aurora:function(){ return auroraStyle({}) }, day:function(){ return getJ(OFM+'styles/liberty').then(function(s0){ return ofmSrc(JSON.parse(JSON.stringify(s0))) }) }, apply:apply, state:function(){ return {style:style,hill:hill,lab:labOn,key:curKey,loaded:loaded,dead:dead,arch:archM} } };

  // ---------- controls in the layer panels ----------
  function row(pn,id,lab,opts,val,fn,top){ if(!pn||document.getElementById(id)) return; var l=document.createElement('label'); l.className=top?'fpt':'fps';
    l.innerHTML=lab+'<select id="'+id+'" aria-label="'+lab+'">'+opts.map(function(o){ return '<option value="'+o[0]+'">'+o[1]+'</option>' }).join('')+'</select>';
    if(top){ var h=pn.querySelector('.fph'); h.insertBefore(l,h.querySelector('.fpx')) } else { var gv=pn.querySelector('.gpxv'); pn.insertBefore(l,gv||null) }
    var s=l.querySelector('select'); s.value=val; s.onchange=function(){ fn(s.value) } }
  row(document.querySelector('.lyrp[aria-label="On road layers"]'),'aw_style','Map style',[['sat','Satellite'],['liberty','Liberty'],['dark','Dark']],style,function(v){ style=v; ls('aw-style',v); apply() });
  window.__gl.setNeon=function(v){ neon=!!v; ls('aw-neon',v?'1':'0'); document.body.classList.toggle('neon',neon); apply() }; window.__gl.neon=function(){ return neon }; document.body.classList.toggle('neon',neon);
  window.__gl.ovt=ovt; /* business search reads the same Overture places file */
  window.__gl.setStores=function(v){ ls('aw-ovt',v?'1':'0'); apply() }; window.__gl.stores=function(){ return ls('aw-ovt')!=='0' };
  /* stores are BC only: switch them on or off as the map crosses the border */ var wasBC=inBC(); map.on('moveend',function(){ var b=inBC(); if(b!==wasBC){ wasBC=b; apply() } });
  window.__gl.setHill=function(v){ hill=!!v; ls('aw-hill',v?'1':'0'); apply() }; window.__gl.hill=function(){ return hill };
  apply();
})();
