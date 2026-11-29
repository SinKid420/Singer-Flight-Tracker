// AwareBC offline data builder (by Josh Singer). Runs on GitHub once a month and makes two small files for the
// offline download: data/bcmain.json (BC main roads, so long routes work with no signal) and data/bcnames.json
// (BC place names, so search works with no signal). Source: BC Government open data (Open Government Licence – BC).
import fs from 'node:fs';
const WFS='https://openmaps.gov.bc.ca/geo/pub/wfs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(u,tries=5){ for(let i=0;i<tries;i++){ try{ const r=await fetch(u,{headers:{'User-Agent':'AwareBC offline builder (github.com/SinKid420/Singer-Flight-Tracker)'}}); if(r.ok) return await r.json(); console.log('HTTP',r.status) }catch(e){ console.log('err',e.message) } await sleep(3000*(i+1)) } throw new Error('failed '+u) }
async function all(type,props,cql,box,gc='GEOMETRY'){ const out=[]; for(let s=0;;s+=10000){
  const f=`BBOX(${gc},${box.join(',')},'EPSG:4326')`+(cql?' AND '+cql:'');
  const u=`${WFS}?service=WFS&version=2.0.0&request=GetFeature&typeName=${type}&outputFormat=json&srsName=EPSG:4326&count=10000&startIndex=${s}&sortBy=OBJECTID&propertyName=${props},${gc}&CQL_FILTER=${encodeURIComponent(f)}`;
  const j=await get(u); const fe=(j&&j.features)||[]; out.push(...fe); if(fe.length<10000) return out } }
async function grid(step,fn){ const boxes=[]; for(let la=48;la<60;la+=step) for(let lo=-139.5;lo<-114;lo+=step) boxes.push([lo,la,Math.min(lo+step,-114),Math.min(la+step,60)].map(v=>+v.toFixed(3)));
  const res=[]; let k=0; async function w(){ while(k<boxes.length){ const b=boxes[k++]; res.push(...await fn(b)) } } await Promise.all([w(),w(),w(),w()]); return res }
// Douglas-Peucker on a line, keeping both ends (ends are junctions in the road atlas)
function simp(pts,tolM){ if(pts.length<3) return pts; const cl=Math.cos(pts[0][1]*Math.PI/180), kx=111320*cl, ky=111320;
  const keep=new Uint8Array(pts.length); keep[0]=keep[pts.length-1]=1; const st=[[0,pts.length-1]];
  while(st.length){ const [a,b]=st.pop(); let md=0, mi=-1; const ax=pts[a][0]*kx, ay=pts[a][1]*ky, bx=pts[b][0]*kx, by=pts[b][1]*ky, dx=bx-ax, dy=by-ay, L=dx*dx+dy*dy;
    for(let i=a+1;i<b;i++){ const px=pts[i][0]*kx, py=pts[i][1]*ky; let t=L?((px-ax)*dx+(py-ay)*dy)/L:0; t=Math.max(0,Math.min(1,t)); const d=Math.hypot(px-ax-t*dx,py-ay-t*dy); if(d>md){ md=d; mi=i } }
    if(md>tolM&&mi>0){ keep[mi]=1; st.push([a,mi],[mi,b]) } }
  return pts.filter((p,i)=>keep[i]) }
const R5=v=>Math.round(v*1e5);
async function roads(){
  const CL=['freeway','highway','arterial','collector','ramp','ferry'];
  const fe=await grid(1,b=>all('WHSE_BASEMAPPING.DRA_DGTL_ROAD_ATLAS_MPAR_SP','DIGITAL_ROAD_ATLAS_LINE_ID,ROAD_CLASS,ROAD_NAME_FULL,ROAD_SURFACE',`ROAD_CLASS IN (${CL.map(c=>`'${c}'`).join(',')})`,b));
  const seen=new Set(), names=[], ni=new Map(), sfs=[], si=new Map(), out=[]; let nv=0;
  const idx=(m,l,v)=>{ v=v||''; if(!m.has(v)){ m.set(v,l.length); l.push(v) } return m.get(v) };
  for(const f of fe){ const p=f.properties||{}, id=p.DIGITAL_ROAD_ATLAS_LINE_ID; if(id==null||seen.has(id)) continue; seen.add(id);
    const g=f.geometry; if(!g) continue; const ls=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
    for(const l of ls){ if(l.length<2) continue; const s=simp(l,12); const flat=[]; let px=0, py=0; for(const c of s){ const x=R5(c[0]), y=R5(c[1]); flat.push(x-px,y-py); px=x; py=y } nv+=s.length;
      out.push([id,CL.indexOf(p.ROAD_CLASS),idx(ni,names,String(p.ROAD_NAME_FULL||'').trim()),idx(si,sfs,String(p.ROAD_SURFACE||'').toLowerCase()),flat]) } }
  const j={v:1,t:new Date().toISOString().slice(0,10),src:'BC Digital Road Atlas (Open Government Licence – BC)',c:CL,s:sfs,n:names,f:out};
  fs.mkdirSync('data',{recursive:true}); fs.writeFileSync('data/bcmain.json',JSON.stringify(j)); console.log('roads',out.length,'lines',nv,'points',(fs.statSync('data/bcmain.json').size/1e6).toFixed(2),'MB') }
async function places(){
  const fe=await grid(2,b=>all('WHSE_BASEMAPPING.GNS_GEOGRAPHICAL_NAMES_SP','GEOGRAPHICAL_NAME,FEATURE_TYPE,LATITUDE,LONGITUDE','',b));
  let rec=[]; try{ rec=((await get(`${WFS}?service=WFS&version=2.0.0&request=GetFeature&typeName=WHSE_FOREST_TENURE.FTEN_REC_SITE_POINTS_SVW&outputFormat=json&count=10000&srsName=EPSG:4326&propertyName=FOREST_FILE_ID,PROJECT_NAME,SITE_LOCATION,GEOMETRY`))||{}).features||[]; console.log('rec sites',rec.length) }catch(e){ console.log('rec sites skipped',e.message) }
  const ty=[], ti=new Map(), seen=new Set(), out=[];
  const T=v=>{ v=String(v||'Place').replace(/\s*\(\d+\)$/,''); if(!ti.has(v)){ ti.set(v,ty.length); ty.push(v) } return ti.get(v) };
  for(const f of fe){ const p=f.properties||{}, n=p.GEOGRAPHICAL_NAME, la=+p.LATITUDE, lo=+p.LONGITUDE; if(!n||!isFinite(la)||!isFinite(lo)) continue; const k=n+la.toFixed(3); if(seen.has(k)) continue; seen.add(k); out.push([n,T(p.FEATURE_TYPE),Math.round(la*1e4),Math.round(lo*1e4)]) }
  for(const f of rec){ const p=f.properties||{}, n=String(p.PROJECT_NAME||'').trim(), c=f.geometry&&f.geometry.coordinates; if(!n||!c) continue; const k=n+c[1].toFixed(3); if(seen.has(k)) continue; seen.add(k);
    out.push([n.replace(/\b\w+/g,w=>w[0].toUpperCase()+w.slice(1).toLowerCase()),T('Rec site'),Math.round(c[1]*1e4),Math.round(c[0]*1e4)]) }
  const j={v:1,t:new Date().toISOString().slice(0,10),src:'BC Geographical Names; BC Recreation Sites (Open Government Licence – BC)',ty,p:out};
  fs.writeFileSync('data/bcnames.json',JSON.stringify(j)); console.log('places',out.length,(fs.statSync('data/bcnames.json').size/1e6).toFixed(2),'MB') }
const which=process.argv[2]||'all';
if(which==='all'||which==='roads') await roads();
if(which==='all'||which==='names') await places();
