/* AwareBC business search (by Josh Singer): finds shops, restaurants, gas, services and other businesses near you or
   near the map, by name or kind ("pizza", "Tim Hortons", "mechanic"), from Overture Maps places (free, monthly).
   It reads the same free places file the Stores layer uses, piece by piece around the spot, so no key or server is needed. */
(function(){
  var PM=window.pmtiles, F=null, Z=14, T={};
  /* ---- tiny reader for the map pieces (Mapbox Vector Tile format), points only ---- */
  function rd(b){ return {b:b,p:0} }
  function vint(r){ var v=0, s=0, c; do{ c=r.b[r.p++]; v+=(c&127)*Math.pow(2,s); s+=7 }while(c>=128); return v }
  function skip(r,w){ if(w===0) vint(r); else if(w===1) r.p+=8; else if(w===2){ var l=vint(r); r.p+=l } else if(w===5) r.p+=4 }
  function str(r){ var l=vint(r), s=r.b.subarray(r.p,r.p+l); r.p+=l; try{ return new TextDecoder().decode(s) }catch(e){ return '' } }
  function packed(r){ var l=vint(r), e=r.p+l, o=[]; while(r.p<e) o.push(vint(r)); return o }
  function value(r,end){ var v=null; while(r.p<end){ var t=vint(r), f=t>>3, w=t&7; if(f===1) v=str(r); else if(f===2){ v=new DataView(r.b.buffer,r.b.byteOffset+r.p,4).getFloat32(0,true); r.p+=4 } else if(f===3){ v=new DataView(r.b.buffer,r.b.byteOffset+r.p,8).getFloat64(0,true); r.p+=8 } else if(f===4||f===5) v=vint(r); else if(f===6){ var n=vint(r); v=(n%2)?-(n+1)/2:n/2 } else if(f===7) v=!!vint(r); else skip(r,w) } return v }
  function decode(buf,lname,z,x,y){ var r=rd(new Uint8Array(buf)), out=[];
    while(r.p<r.b.length){ var t=vint(r); if((t>>3)!==3||(t&7)!==2){ skip(r,t&7); continue } var le=vint(r)+r.p, name='', keys=[], vals=[], feats=[], ext=4096;
      while(r.p<le){ var t2=vint(r), f=t2>>3, w=t2&7;
        if(f===1) name=str(r); else if(f===3) keys.push(str(r)); else if(f===4){ var ve=vint(r)+r.p; vals.push(value(r,ve)); r.p=ve } else if(f===5) ext=vint(r);
        else if(f===2){ var fe=vint(r)+r.p, ft={tags:[],geom:[]}; while(r.p<fe){ var t3=vint(r), f3=t3>>3; if(f3===2) ft.tags=packed(r); else if(f3===4) ft.geom=packed(r); else skip(r,t3&7) } feats.push(ft); r.p=fe }
        else skip(r,w) }
      if(lname&&name!==lname) continue;
      feats.forEach(function(ft){ if(ft.geom.length<3) return; var gx=ft.geom[1], gy=ft.geom[2]; gx=(gx>>1)^(-(gx&1)); gy=(gy>>1)^(-(gy&1));
        var p={}; for(var i=0;i+1<ft.tags.length;i+=2) p[keys[ft.tags[i]]]=vals[ft.tags[i+1]];
        var n=Math.pow(2,z), lon=(x+gx/ext)/n*360-180, yy=Math.PI*(1-2*(y+gy/ext)/n), lat=Math.atan(Math.sinh(yy))*180/Math.PI; out.push({p:p,lat:lat,lon:lon}) }) }
    return out }
  function file(){ if(F) return F; var o=window.__gl&&window.__gl.ovt; if(!o||!PM) return Promise.reject(0);
    F=o().then(function(i){ if(!i) throw 0; var pm=new PM.PMTiles(i.u); return pm.getHeader().then(function(h){ Z=Math.min(h.maxZoom||14,14); return {pm:pm,i:i} }) }).catch(function(e){ F=null; throw e }); return F }
  function tile(f,z,x,y){ var k=z+'/'+x+'/'+y; if(T[k]) return T[k]; T[k]=f.pm.getZxy(z,x,y).then(function(t){ return t&&t.data?decode(t.data,f.i.layer,z,x,y):[] }).catch(function(){ delete T[k]; return [] }); return T[k] }
  function nm(p,nf){ var v=p[nf]; if(v==null) v=p['@name']||p.name||p['names.primary']||p.names; if(typeof v==='string'&&v.charAt(0)==='{'){ try{ var j=JSON.parse(v); v=j.primary||'' }catch(e){} } return String(v||'').trim() }
  function cat(p){ var c=p.basic_category||p['categories.primary']||p['@category']||p.categories||''; if(typeof c==='string'&&c.charAt(0)==='{'){ try{ c=JSON.parse(c).primary||'' }catch(e){} } return String(c||'').replace(/_/g,' ') }
  function closed(p){ return /closed/.test(String(p.operating_status||'')) }
  /* search about 5 km around the spot (7 × 7 map pieces); a second search nearby is instant */
  window.__ovtFind=function(q,R){ q=String(q||'').toLowerCase().trim(); if(q.length<2||navigator.onLine===false) return Promise.resolve([]);
    return file().then(function(f){ var n=Math.pow(2,Z), cx=Math.floor((R.lon+180)/360*n), r0=R.lat*Math.PI/180, cy=Math.floor((1-Math.log(Math.tan(r0)+1/Math.cos(r0))/Math.PI)/2*n), jobs=[];
      for(var dx=-3;dx<=3;dx++) for(var dy=-3;dy<=3;dy++) jobs.push(tile(f,Z,cx+dx,cy+dy));
      return Promise.all(jobs).then(function(L2){ var out=[], seen={}, words=q.split(/\s+/);
        L2.forEach(function(a){ a.forEach(function(it){ var p=it.p; if(closed(p)) return; var name=nm(p,f.i.nf); if(!name) return; var c=cat(p), hay=(name+' '+c).toLowerCase();
          if(!words.every(function(w){ return hay.indexOf(w)>=0 })) return; var k=name.toLowerCase()+it.lat.toFixed(3)+it.lon.toFixed(3); if(seen[k]) return; seen[k]=1;
          var cc=c?c.charAt(0).toUpperCase()+c.slice(1):'Business', fuel=/gas station|fuel/.test(c), hosp=/hospital|emergency|clinic|doctor|medical/.test(c);
          out.push({n:name,t:cc,lat:it.lat,lon:it.lon,ic:hosp?'🏥':fuel?'⛽':'',bg:'#fce4ec',z:17,rank:name.toLowerCase().indexOf(q)>=0?-1:0}) }) });
        return out.slice(0,40) }) }) };
})();
