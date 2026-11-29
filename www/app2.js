  // ---- Search: find a place (hospital, gas, rec site, creek, lake, town, FSR) and go there ----
  (function(){ var A=window.__AW; if(!A||!A.map) return; var map=A.map, esc=A.esc, seg=document.querySelector('.seg'); if(!seg) return;
    var MAG='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';
    var SITES='https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&typeName=WHSE_FOREST_TENURE.FTEN_REC_SITE_POINTS_SVW&outputFormat=json&count=5000&srsName=EPSG:4326&propertyName=FOREST_FILE_ID,PROJECT_NAME,SITE_LOCATION,GEOMETRY';
    var btn=document.createElement('button'); btn.type='button'; btn.id='srch'; btn.setAttribute('aria-label','Search places'); btn.innerHTML=MAG; document.body.appendChild(btn);
    var box=document.createElement('div'); box.id='srbox'; box.hidden=true; box.setAttribute('role','dialog'); box.setAttribute('aria-label','Search places');
    box.innerHTML='<div class="srbar">'+MAG+'<input id="srq" type="search" placeholder="Search all of Canada: places, creeks, rec sites…" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Search"><button type="button" class="srx" aria-label="Close search">✕</button></div>'+
      '<div class="srres"><div class="srchips"><button type="button" data-c="hosp">🏥 Hospital</button><button type="button" data-c="gas">⛽ Gas</button><button type="button" data-c="rec">⛺ Rec sites</button></div><div id="srlist"></div></div>';
    document.body.appendChild(box);
    var q=box.querySelector('#srq'), list=box.querySelector('#srlist'), res=[], seq=0, tmr=null, sites=null, sitesP=null;
    // the button sits just right of the map styles (Map / Satellite / Terrain / FSR)
    function place(){ var r=seg.getBoundingClientRect(); if(!r.width){ btn.style.display='none'; return } btn.style.display=''; btn.style.left=Math.round(r.right+16)+'px'; btn.style.top=Math.round(r.top+(r.height-40)/2)+'px' }
    place(); window.addEventListener('resize',place); if(window.ResizeObserver) new ResizeObserver(place).observe(seg); seg.addEventListener('click',function(){ setTimeout(place,50) });
    function ref(){ var m=A.me&&A.me(); if(m&&isFinite(m.lat)&&isFinite(m.lon)&&(m.lat||m.lon)) return {lat:m.lat,lon:m.lon}; var c=map.getCenter(); return {lat:c.lat,lon:c.lng} }
    function km(a,b,c,d){ var r=Math.PI/180, x=Math.sin((c-a)*r/2), y=Math.sin((d-b)*r/2), h=x*x+Math.cos(a*r)*Math.cos(c*r)*y*y; return 12742*Math.asin(Math.sqrt(h)) }
    function kmT(k){ return k<10?k.toFixed(1)+' km':Math.round(k)+' km' }
    function cap(s){ return String(s||'').toLowerCase().replace(/\b[a-z]/g,function(c){return c.toUpperCase()}) }
    function open(){ box.hidden=false; document.body.classList.add('srchon'); loadSites(); setTimeout(function(){ q.focus() },30); if(!q.value) chipsOnly() }
    function close(){ box.hidden=true; document.body.classList.remove('srchon'); q.blur() }
    btn.onclick=open; box.querySelector('.srx').onclick=close;
    document.addEventListener('keydown',function(e){ if(e.key==='Escape'&&!box.hidden) close() });
    map.on('click',function(){ if(!box.hidden) close() });
    function loadSites(){ if(sites||sitesP) return sitesP; sitesP=fetch(SITES).then(function(r){ return r.ok?r.json():null }).then(function(j){ if(!j||!j.features) throw 0;
      sites=j.features.filter(function(f){ return f.geometry&&f.geometry.coordinates }).map(function(f){ var p=f.properties||{}, c=f.geometry.coordinates; return {n:p.PROJECT_NAME||'Recreation site', loc:p.SITE_LOCATION, lat:c[1], lon:c[0]} }); return sites }).catch(function(){ sitesP=null; return null }); return sitesP }
    function chipsOnly(){ res=[]; list.innerHTML='<div class="srhint">Type a place, or tap a quick search.</div>' }
    // results: newest list is drawn as soon as any source answers, nearest first
    // clean results: simple icon, short type, then town and BC / US
    var IC={road:['#5f6368','#f1f3f4','<path d="M8 3 5 21M16 3l3 18M12 4v3M12 11v3M12 18v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'],
      fsr:['#188038','#e6f4ea','<path d="M12 2 6 10h3l-4 6h5v5h4v-5h5l-4-6h3z"/>'], water:['#1a73e8','#e8f0fe','<path d="M12 2.5S5 10.2 5 14.5a7 7 0 0 0 14 0C19 10.2 12 2.5 12 2.5z"/>'],
      mtn:['#795548','#efebe9','<path d="M2 20 9 7l4 7 2-3 7 9z"/>'], town:['#1a73e8','#e8f0fe','<path d="M12 3 3 10.5V21h6v-6h6v6h6V10.5z"/>'],
      rec:['#e37400','#fef3e0','<path d="M12 3 2 20h20zM12 10l-4 10h8z" fill-rule="evenodd"/>'], hosp:['#d93025','#fce8e6','<path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z"/>'],
      gas:['#1a73e8','#e8f0fe','<path d="M5 3h9v18H5zM7 5v5h5V5zM15 8l3 3v7a1.5 1.5 0 0 0 3 0V9l-3-3-1 1 2 2v9h-1v-6h-3z"/>'],
      biz:['#c2185b','#fce4ec','<path d="M6 7V6a6 6 0 0 1 12 0v1h3l-1 14H4L3 7zm2 0h8V6a4 4 0 0 0-8 0z"/>'], home:['#0b8043','#e6f4ea','<path d="M12 3 2 11h3v9h5v-6h4v6h5v-9h3z"/>'], place:['#5f6368','#f1f3f4','<path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z"/>']};
    var ROADT=/^(unclassified|residential|track|tertiary|secondary|primary|trunk|service|road|living street|motorway|street)$/i;
    function region(la,lo){ if(la>=60) return lo>-123.8?'NT, Canada':'Yukon, Canada';
      if(la>=48.3&&(la>=49||lo<-123.2)){ var e=la<53.8?-114.05-(la-49)*1.24:-120; return lo<e?'BC':'Alberta, Canada' }
      return lo<-117.04?'WA, US':lo<-111.05?'ID, US':'MT, US' }
    function tidy(it){ if(it.ty!=null) return; var p=String(it.t||'').split(' · ').filter(function(x){ return x&&x!=='AwareBC' }), ty=p[0]||'Place', w=(p[1]||'').replace(/^near /i,'');
      if(it.rank===-1&&w.indexOf(',')>0) w=w.split(',').pop().trim(); // AwareBC: the town from the address
      var e=it.ic||''; it.k=e==='💧'?'water':e==='🛣'?'fsr':e==='⛰'?'mtn':e==='🏘'?'town':e==='⛺'?'rec':e==='🏥'?'hosp':e==='⛽'?'gas':e==='🏠'?'home':it.rank===-1?'biz':ROADT.test(ty)?'road':'place';
      var pm=w.match(/\(([^)]+)\)/); if(pm) w=pm[1]; w=w.replace(/^(Regional District of|Electoral Area)\s*/i,'').replace(/\s*Regional District$/i,''); if(ROADT.test(ty)) ty='Road'; if(/^forest service road$/i.test(ty)) ty='Forest road'; it.ty=ty; it.w=w; it.rg=it.rg||region(it.lat,it.lon) }
    // one result per real place: same name (ignoring case, punctuation and "the"), same kind, close together (rivers and roads are long, so they may be further apart)
    function nk(n){ return String(n||'').toLowerCase().replace(/^the\s+/,'').replace(/[^a-z0-9]+/g,' ').replace(/\b(creek|crk|cr)\b/g,'creek').replace(/\b(road|rd)\b/g,'road').replace(/\b(mount|mt)\b/g,'mount').trim() }
    function same(a,b){ var g=function(k){ return k==='road'||k==='fsr'?'r':k==='place'?'*':k }, ga=g(a.k), gb=g(b.k); if(nk(a.n)!==nk(b.n)) return false; if(ga!==gb&&ga!=='*'&&gb!=='*') return false;
      var far=ga==='water'||ga==='r'?0.25:ga==='town'?0.12:0.05; return Math.abs(a.lat-b.lat)<far&&Math.abs(a.lon-b.lon)<far*1.5 }
    function add(id,items){ if(id!==seq) return; var R=ref(); items.forEach(function(it){ tidy(it); it.d=km(R.lat,R.lon,it.lat,it.lon); var h=null; for(var i=0;i<res.length;i++) if(same(res[i],it)){ h=res[i]; break }
      if(!h) res.push(it); else if(!h.w&&it.w) h.w=it.w }); draw(id); towns(id) }
    // fill in the nearest town for results that don't have one (OpenStreetMap, top results only)
    var TW={}, twBusy=false;
    function cleanTown(p){ var t=p.city||p.town||p.village||p.locality||p.district||''; if(!t&&p.county){ var m=String(p.county).match(/\(([^)]+)\)/); t=m?m[1]:String(p.county).replace(/^(Regional District of|Electoral Area|Area [A-Z])\s*/i,'').replace(/\s*Regional District$/i,'') } return t }
    function towns(id){ if(twBusy||navigator.onLine===false) return; var it=null; for(var i=0;i<Math.min(res.length,10);i++){ var r=res[i]; if(!r.w&&!r.twd){ it=r; break } } if(!it) return;
      it.twd=1; var k=it.lat.toFixed(2)+','+it.lon.toFixed(2); if(TW[k]!=null){ if(TW[k]&&TW[k]!==it.n) it.w=TW[k]; draw(id); return towns(id) }
      twBusy=true; J('https://photon.komoot.io/reverse?lat='+it.lat.toFixed(5)+'&lon='+it.lon.toFixed(5)+'&limit=1&lang=en').then(function(j){ TW[k]=cleanTown((j.features&&j.features[0]||{}).properties||{}) }).catch(function(){ TW[k]='' })
        .then(function(){ twBusy=false; if(TW[k]&&TW[k]!==it.n) it.w=TW[k]; if(id===seq){ draw(id); towns(id) } }) }
    var pend=0;
    var warmT=null; function warmTop(){ clearTimeout(warmT); warmT=setTimeout(function(){ if(!window.__warm) return; res.slice(0,3).forEach(function(it){ var far=map.distance(map.getCenter(),[it.lat,it.lon])>30000; window.__warm(it.lat,it.lon,far?(it.z||13):Math.max(it.z||13,Math.min(map.getZoom(),17))) }) },400) }
    function draw(id){ if(id!==seq) return; warmTop(); var s=String(q.value||'').trim().toLowerCase();
      res.sort(function(a,b){ var t=function(x){ var n=x.n.toLowerCase(); return !s?1:n===s?0:n.indexOf(s)===0?1:2 }, sa=t(a), sb=t(b); /* exact name first (Smithers before Smithers Landing) */ return (a.rank||0)-(b.rank||0)||sa-sb||a.d-b.d });
      var h=res.slice(0,14).map(function(it,i){ var c=IC[it.k]||IC.place, w=it.w&&it.w.toLowerCase()!==it.n.toLowerCase()?it.w:'', sub=it.ty+' · '+(w?w+', '+it.rg:(it.rg==='BC'?'BC, Canada':it.rg.replace(/^WA,/,'Washington,').replace(/^ID,/,'Idaho,').replace(/^MT,/,'Montana,')));
        return '<button type="button" class="srr" data-i="'+i+'"><span class="sri" style="color:'+c[0]+';background:'+c[1]+'"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'+c[2]+'</svg></span><span class="srt"><b>'+esc(it.n)+'</b><small>'+esc(sub)+'</small></span><span class="srk">'+kmT(it.d)+'</span></button>' }).join('');
      if(!h) h='<div class="srhint">'+(pend?'Searching…':(navigator.onLine?'No places found. Check the spelling, or try a town or street name.':'No signal: searching saved places and rec sites.'))+'</div>';
      else if(pend) h+='<div class="srhint">Searching…</div>';
      list.innerHTML=h }
    list.onclick=function(e){ var b=e.target.closest&&e.target.closest('.srr'); if(!b) return; var it=res[+b.getAttribute('data-i')]; if(!it) return; close();
      var ll=L.latLng(it.lat,it.lon), z=map.distance(map.getCenter(),[it.lat,it.lon])>30000?(it.z||13):Math.max(it.z||13,Math.min(map.getZoom(),17)), pin=function(){ if(window.__pin) window.__pin(ll,it.n) };
      if(window.__goTo) window.__goTo(ll,z,pin); else { map.once('moveend',function(){ setTimeout(pin,60) }); map.flyTo(ll,z,{duration:1.2}) } };
    /* each source gets 9 s at most, and only the newest search counts down (old answers used to leave "Searching…" on forever) */
    function run(src,id,fn){ pend++; draw(id); var done=false, t=setTimeout(function(){ fin([]) },9000);
      function fin(items){ if(done) return; done=true; clearTimeout(t); if(id!==seq) return; pend=Math.max(0,pend-1); add(id,items||[]) }
      try{ fn().then(fin,function(){ fin([]) }) }catch(e){ fin([]) } }
    function J(u){ var ac=window.AbortController?new AbortController():null, t=setTimeout(function(){ if(ac) ac.abort() },8500); return fetch(u,ac?{signal:ac.signal}:{}).then(function(r){ clearTimeout(t); if(!r.ok) throw 0; return r.json() },function(e){ clearTimeout(t); throw e }) }
    function bbox(R,dx,dy){ return [R.lon-dx,R.lat-dy,R.lon+dx,R.lat+dy] }
    function recSites(s){ return loadSites().then(function(a){ return (a||[]).filter(function(x){ return !s||x.n.toLowerCase().indexOf(s)>=0 }).map(function(x){ return {n:x.n===x.n.toUpperCase()?cap(x.n):x.n, t:'Rec site'+(x.loc?' · near '+cap(x.loc):''), lat:x.lat, lon:x.lon, ic:'⛺', bg:'#fff3cd', z:14} }) }) }
    function names(s){ return J('https://apps.gov.bc.ca/pub/bcgnws/names/search?outputFormat=json&name='+encodeURIComponent(s)+'&itemsPerPage=20&outputSRS=4326&embed=0').then(function(j){
      return (j.features||[]).filter(function(f){ var n=f.properties&&f.properties.name; return n&&n.toLowerCase().indexOf(s)>=0&&f.geometry&&f.geometry.coordinates }).map(function(f){ var p=f.properties, c=p.featureCategoryDescription||'', t=String(p.featureType||'').replace(/\s*\(\d+\)$/,'');
        var w=/water/i.test(c), m=/Mountain|Peak|Ridge|Range/i.test(t), town=/Populated|Municipal|Unincorporated|Rural/i.test(c);
        return {n:p.name, t:t||'Place', lat:f.geometry.coordinates[1], lon:f.geometry.coordinates[0], ic:w?'💧':m?'⛰':town?'🏘':'📍', bg:w?'#e0f7fa':m?'#eceff1':town?'#e8f0fe':'#f1f3f4', z:town?12:13} }) }) }
    // all of Canada: the federal Canadian Geographical Names Database (creeks, lakes, mountains, towns, rec sites in every province)
    var PV={10:'NL',11:'PE',12:'NS',13:'NB',24:'QC',35:'ON',46:'MB',47:'SK',48:'AB',59:'BC',60:'YT',61:'NT',62:'NU'};
    var CN={CITY:'City',TOWN:'Town',VILG:'Village',HAM:'Hamlet',UNP:'Community',IR:'First Nation reserve',PARK:'Park',RIV:'River',RIVF:'River feature',FALL:'Falls',LAKE:'Lake',SPRG:'Spring',BAY:'Bay',ISL:'Island',MTN:'Mountain',VALL:'Valley',GLAC:'Glacier',CAMP:'Campsite',RECR:'Recreation site',ROAD:'Road',RAIL:'Railway',AIR:'Airport',CAPE:'Point',BCH:'Beach',CHAN:'Channel',RAP:'Rapids',CLF:'Cliff',PLN:'Plain',FOR:'Forest',CAVE:'Cave'};
    var STAB={'British Columbia':'BC','Alberta':'AB','Saskatchewan':'SK','Manitoba':'MB','Ontario':'ON','Quebec':'QC','Québec':'QC','New Brunswick':'NB','Nova Scotia':'NS','Prince Edward Island':'PE','Newfoundland and Labrador':'NL','Yukon':'YT','Northwest Territories':'NT','Nunavut':'NU'};
    function stRg(st,cc){ cc=String(cc||'').toUpperCase(); if(cc==='CA'&&STAB[st]) return STAB[st]==='BC'?'BC':STAB[st]+', Canada'; if(cc==='US'&&st) return st+', US'; return '' }
    function cgn(s,R){ var u='https://geogratis.gc.ca/services/geoname/en/geonames.json?q='+encodeURIComponent(s)+'&num=25';
      function go(x){ return J(x).then(function(j){ return (j.items||[]).filter(function(f){ return f.name&&isFinite(f.latitude) }).map(function(f){ var c=f.concise&&f.concise.code||'', nm=f.name, pv=PV[+(f.province&&f.province.code)]||'';
          var ty=/\bcreek\b/i.test(nm)?'Creek':/\bbrook\b/i.test(nm)?'Brook':CN[c]||'Place', w=/^(RIV|RIVF|FALL|LAKE|SPRG|BAY|RAP|CHAN)$/.test(c), m=/^(MTN|CLF|GLAC|VALL)$/.test(c), town=/^(CITY|TOWN|VILG|HAM|UNP|IR)$/.test(c);
          return {n:nm, t:ty, rg:pv?(pv==='BC'?'BC':pv+', Canada'):'', lat:+f.latitude, lon:+f.longitude, ic:w?'💧':m?'⛰':town?'🏘':c==='ROAD'?'🛣':c==='CAMP'||c==='RECR'?'⛺':'📍', bg:'#f1f3f4', z:town?12:13} }) }) }
      return go(u).catch(function(){ var r=window.__AW&&window.__AW.relay&&window.__AW.relay(); if(!r) throw 0; return go(r.replace(/\/?$/,'/')+'?u='+encodeURIComponent(u)) }) } // through the AwareBC relay if the phone can't reach it directly
    function photon(s,tag,R,dx,dy,rank){ return J('https://photon.komoot.io/api/?q='+encodeURIComponent(s)+'&limit=10&lang=en&lat='+R.lat.toFixed(3)+'&lon='+R.lon.toFixed(3)+(dx?'&bbox='+bbox(R,dx,dy).map(function(v){return v.toFixed(3)}).join(','):'')+(tag?'&osm_tag='+tag:'')).then(function(j){
      return (j.features||[]).filter(function(f){ var p=f.properties||{}; return p.name&&p.osm_key!=='waterway' }).map(function(f){ var p=f.properties, v=p.osm_value||'', k=p.osm_key||'', c=f.geometry.coordinates, hosp=v==='hospital'||v==='clinic', fuel=v==='fuel', town=k==='place';
        var where=p.city||p.town||p.village||p.county||''; if(where===p.name) where='';
        return {n:p.name, t:(hosp?'Hospital':fuel?'Gas station':town?cap(v):cap(v.replace(/_/g,' ')))+(where?' · '+where:''), rg:stRg(p.state,p.countrycode), lat:c[1], lon:c[0], ic:hosp?'🏥':fuel?'⛽':town?'🏘':'📍', bg:hosp?'#fde2e1':fuel?'#fde2e1':town?'#e8f0fe':'#f1f3f4', z:hosp||fuel?16:town?12:15, rank:rank||0} }) }) }
    /* street addresses anywhere in BC, from the BC Government address finder (free, no key) */
    function addr(s){ var dg=/\d/.test(s); if(!dg&&s.split(/\s+/).length<2) return Promise.resolve([]);
      return J('https://geocoder.api.gov.bc.ca/addresses.json?addressString='+encodeURIComponent(s)+'&maxResults=6&echo=false&brief=true&autoComplete=true&minScore='+(dg?55:80)+'&outputSRS=4326&locationDescriptor=accessPoint').then(function(j){
        return (j.features||[]).filter(function(f){ var m=f.properties&&f.properties.matchPrecision; return /CIVIC_NUMBER|BLOCK|STREET/.test(m||'')&&f.geometry }).map(function(f){ var a=String(f.properties.fullAddress||''), parts=a.split(','), c=f.geometry.coordinates, civic=/CIVIC_NUMBER|BLOCK/.test(f.properties.matchPrecision);
          return {n:parts[0].trim(), t:(civic?'Address':'Street')+(parts[1]?' · '+parts[1].trim():''), lat:c[1], lon:c[0], ic:'🏠', z:civic?18:16, rank:civic&&dg?-2:0} }) }) }
    function fsr(s,R){ var t=s.replace(/[^a-z0-9 \-]/gi,'').toUpperCase(); if(t.length<2) return Promise.resolve([]); var b=bbox(R,2.5,1.8);
      var u='https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&typeName=WHSE_FOREST_TENURE.FTEN_ROAD_SECTION_LINES_SVW&outputFormat=json&srsName=EPSG:4326&count=40&propertyName=ROAD_SECTION_NAME,GEOMETRY&CQL_FILTER='+encodeURIComponent("RETIREMENT_DATE IS NULL AND FILE_TYPE_DESCRIPTION='Forest Service Road' AND ROAD_SECTION_NAME ILIKE '%"+t+"%' AND BBOX(GEOMETRY,"+b.map(function(v){return v.toFixed(3)}).join(',')+",'EPSG:4326')");
      return J(u).then(function(j){ var seen={}, o=[]; (j.features||[]).forEach(function(f){ var n=f.properties&&f.properties.ROAD_SECTION_NAME, g=f.geometry; if(!n||!g||seen[n]) return; var c=g.type==='MultiLineString'?g.coordinates[0]:g.coordinates; if(!c||!c.length) return; seen[n]=1; var m=c[Math.floor(c.length/2)];
        o.push({n:(cap(n)+(/FSR|ROAD|RD$/i.test(n)?'':' FSR')).replace(/\bFsr\b/,'FSR'), t:'Forest Service Road', lat:m[1], lon:m[0], ic:'🛣', bg:'#fde2e1', z:14, rank:/\d{3,}/.test(n)?2:1}) });
        return o.sort(function(a,b){ return a.rank-b.rank }).slice(0,5) }) }
    function go(kind){ var id=++seq, R=ref(); res=[]; pend=0;
      if(kind==='hosp'){ q.value='Hospital'; run('h',id,function(){ return photon('hospital','amenity:hospital',R,3,2) }) }
      else if(kind==='gas'){ q.value='Gas'; ['gas station','petro','esso','shell','co-op','husky','chevron','mobil','canco'].forEach(function(w){ run('g',id,function(){ return photon(w,'amenity:fuel',R,1.5,1) }) }) }
      else if(kind==='rec'){ q.value='Rec sites'; run('r',id,function(){ return recSites('').then(function(a){ return a.sort(function(x,y){ return km(R.lat,R.lon,x.lat,x.lon)-km(R.lat,R.lon,y.lat,y.lon) }).slice(0,25) }) }) } }
    box.querySelector('.srchips').onclick=function(e){ var b=e.target.closest&&e.target.closest('button[data-c]'); if(b) go(b.getAttribute('data-c')) };
    function search(){ var s=String(q.value||'').trim(), l=s.toLowerCase(); if(s.length<2){ seq++; chipsOnly(); return }
      if(/^(hospitals?|er|emergency|clinic)$/.test(l)) return go('hosp'); if(/^(gas|fuel|gas stations?)$/.test(l)) return go('gas'); if(/^(rec|rec sites?|camping|campgrounds?|camps?)$/.test(l)) return go('rec');
      var id=++seq, R=ref(); res=[]; pend=0;
      run('r',id,function(){ return recSites(l) });
      if(window.__awp) run('a',id,function(){ return Promise.resolve(window.__awp.search(l)) }); // AwareBC's own places first
      var off=function(){ return window.__offNames?window.__offNames(l):Promise.resolve([]) };
      if(navigator.onLine===false) run('o',id,off);
      if(navigator.onLine!==false){ run('n',id,function(){ return names(l).catch(off) }); run('p',id,function(){ return photon(s,'',R,4,3) }); run('w',id,function(){ return photon(s,'',R,0,0,1) }); run('c',id,function(){ return cgn(s,R) }); run('h',id,function(){ return addr(s) }); if(window.__ovtFind) run('b',id,function(){ var c=map.getCenter(), R2=km(R.lat,R.lon,c.lat,c.lng)>8?{lat:c.lat,lon:c.lng}:R; return window.__ovtFind(l,R2) }); /* businesses near you, or near the map if you're looking somewhere else */ run('f',id,function(){ return fsr(l,R) }) } }
    q.addEventListener('input',function(){ clearTimeout(tmr); tmr=setTimeout(search,220) });
    q.addEventListener('keydown',function(e){ if(e.key==='Enter'){ clearTimeout(tmr); search(); q.blur() } });
  })();
