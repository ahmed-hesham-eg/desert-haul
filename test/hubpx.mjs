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
const out = await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390; const rc=new THREE.Raycaster(); rc.far=4000;
  const proj=(v)=>{const q=v.clone().project(cam); return [(q.x*0.5+0.5)*W,(-q.y*0.5+0.5)*H];};
  let rim=null; scene.traverse(o=>{ if(o.name==='steeringRim') rim=o; });
  const hubW=rim.getWorldPosition(new THREE.Vector3()); const hc=proj(hubW);
  const inWheel=(o)=>{ let n=o; while(n){ if(/SteeringWheel/.test(n.name||'')) return true; n=n.parent; } return false; };
  const hitAt=(x,y)=>{ rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)), cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    return h? {d:h.distance, wheel:inWheel(h.object), name:(h.object.name||'?')} : null; };
  // walk left and right along the hub's row until the nearest hit stops being the wheel
  const walk=(dx)=>{ let x=Math.round(hc[0]); const start=hitAt(x,Math.round(hc[1]));
    for(let i=0;i<200;i++){ x+=dx; const h=hitAt(x,Math.round(hc[1])); if(!h||!h.wheel) return {edge:x, d0:start?start.d:null, dEdge:h?h.d:null}; }
    return null; };
  // the wheel's own outer edge, for the ratio
  let l=hc[0], r=hc[0];
  for(let i=0;i<250;i++){ const h=hitAt(Math.round(l-1),Math.round(hc[1])); if(!h||!h.wheel) break; l--; }
  for(let i=0;i<250;i++){ const h=hitAt(Math.round(r+1),Math.round(hc[1])); if(!h||!h.wheel) break; r++; }
  return { hubScreen:[+hc[0].toFixed(1),+hc[1].toFixed(1)], wheelSpan:[+l.toFixed(1),+r.toFixed(1)], wheelWidth:+(r-l).toFixed(1),
    hubLeft:walk(-1), hubRight:walk(1) };
});
console.log(JSON.stringify(out));
await b.close(); srv.close();
