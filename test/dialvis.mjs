import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390; const rc=new THREE.Raycaster(); rc.far=4000;
  const top=(px,py)=>{rc.setFromCamera(new THREE.Vector2((px/W)*2-1,1-2*(py/H)),cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    if(!h) return {n:'',d:0};
    let x=h.object, nm=''; while(x){ if(x.name) nm=x.name; if(/Gauge_Faces|Needle_|steeringRim|wheelHub|wheelSpoke|Object_17|centreDisplay|trim|cabInterior/.test(x.name||'')) break; x=x.parent;}
    return {n:(x&&x.name)||h.object.name||h.object.type, d:+h.distance.toFixed(3)};};
  const discs={speedo:[439.6,276.9,27.7], tacho:[539.7,276.9,27.7]};
  const res={};
  for(const k in discs){const [cx,cy,r]=discs[k]; let tot=0,gauge=0,dash=0,wheel=0,other=0, dsum=0;
    for(let y=Math.round(cy-r);y<=cy+r;y+=2)for(let x=Math.round(cx-r);x<=cx+r;x+=2){
      if(Math.hypot(x-cx,y-cy)>r) continue; tot++;
      const t=top(x,y);
      if(/Gauge_Faces|Needle_|centreDisplay/.test(t.n)) gauge++;
      else if(/Object_17/.test(t.n)) dash++;
      else if(/steeringRim|wheelHub|wheelSpoke/.test(t.n)) wheel++;
      else other++;
    }
    res[k]={tot,gauge,dash,wheel,other,pctVisible:+(100*gauge/tot).toFixed(1)};}
  // depth gap: gauge face vs dash along the tacho centre ray
  rc.setFromCamera(new THREE.Vector2((539.7/W)*2-1,1-2*(276.9/H)),cam);
  const hs=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible);
  const nm=(o)=>{let x=o;while(x){if(/Object_17|Gauge_Faces|steeringRim/.test(x.name||''))return x.name;x=x.parent;}return o.name;};
  res.depths=hs.slice(0,4).map(h=>nm(h.object)+'@'+h.distance.toFixed(3));
  let gf=null; scene.traverse(o=>{if(!gf&&o.name==='Gauge_Faces'){const wp=o.getWorldPosition(new THREE.Vector3());if(wp.z>12)g=o,gf=o;}});
  if(gf){const wp=gf.getWorldPosition(new THREE.Vector3()); res.gaugeWorld=[+wp.x.toFixed(3),+wp.y.toFixed(3),+wp.z.toFixed(3)];}
  const eye=cam.getWorldPosition(new THREE.Vector3()); res.eye=[+eye.x.toFixed(3),+eye.y.toFixed(3),+eye.z.toFixed(3)];
  return res;
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
