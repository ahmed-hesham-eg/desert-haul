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
const mode=process.env.TOD||'dusk';
await p.evaluate((m)=>{ const w=window.__world; if(w&&w.timeOfDay) w.timeOfDay.set(m,{instant:true}); }, mode);
await new Promise(r=>setTimeout(r,900));
await p.evaluate(()=>{ for (const id of ['hud','ctl']) { const e=document.getElementById(id); if(e) e.style.display='none'; } document.querySelectorAll('.dh-map,.dh-top,.dh-strip,#gearsel,#hitch').forEach(e=>e.style.display='none'); });
await new Promise(r=>setTimeout(r,250));
const rows=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390; const rc=new THREE.Raycaster(); rc.far=4000; const out=[];
  const nm=(o)=>{ let x=o; while(x){ if(x.name==='cabInterior') return o.name||'?'; x=x.parent; } return 'outside'; };
  for(let y=140;y<340;y+=6) for(let x=180;x<720;x+=6){
    rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)),cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    if(!h||!h.face) continue;
    const n=h.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(h.object.matrixWorld)).normalize();
    out.push([x,y,+n.y.toFixed(2),nm(h.object),+h.point.y.toFixed(2)]);
  }
  return out;
});
console.log(JSON.stringify(rows));
await p.screenshot({path:'/downloads/dashtop.png'});
await b.close(); srv.close();
