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
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,1000));
const out = await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera, T=window.__truck; scene.updateMatrixWorld(true);
  const W=844,H=390; const rc=new THREE.Raycaster(); rc.far=4000;
  const proj=(v)=>{const q=v.clone().project(cam); return [(q.x*0.5+0.5)*W,(-q.y*0.5+0.5)*H];};
  // the cluster's screen box, from the gauge mesh
  let g=null; scene.traverse(o=>{ if(!g && o.isMesh && o.name==='Gauge_Faces'){ const wp=o.getWorldPosition(new THREE.Vector3()); if (wp.z>12.0) g=o; } });
  if(!g) return {err:'no cab gauge mesh'};
  const pos=g.geometry.attributes.position; const v=new THREE.Vector3();
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(g.matrixWorld); const s=proj(v);
    x0=Math.min(x0,s[0]);x1=Math.max(x1,s[0]);y0=Math.min(y0,s[1]);y1=Math.max(y1,s[1]); }
  const box={l:x0,r:x1,t:y0,b:y1};
  const isWheel=(o)=>{ let n=o; while(n){ if(/SteeringWheel|steeringRim/.test(n.name||'')) return true; n=n.parent; } return false; };
  const isGauge=(o)=>{ let n=o; while(n){ if(/Gauge_Faces|Needle_/.test(n.name||'')) return true; n=n.parent; } return false; };
  let tot=0, occWheel=0, seenGauge=0;
  for(let y=Math.floor(box.t); y<=Math.ceil(box.b); y+=4) for(let x=Math.floor(box.l); x<=Math.ceil(box.r); x+=4){
    rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)), cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    if(!h) continue; tot++;
    if(isGauge(h.object)) seenGauge++;
    else if(isWheel(h.object)) occWheel++;
  }
  return { box:{l:+box.l.toFixed(0),r:+box.r.toFixed(0),t:+box.t.toFixed(0),b:+box.b.toFixed(0)},
    samples:tot, gaugeVisible:seenGauge, wheelInFront:occWheel,
    occludedPct: +(100*occWheel/Math.max(1,tot)).toFixed(1) };
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
