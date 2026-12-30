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
// DUSK unless DUSK=0: the sun on the horizon, the condition the reference frames show
if (process.env.DUSK !== '0') { await p.evaluate(()=>{ const w=window.__world; if(w&&w.timeOfDay) w.timeOfDay.set('dusk',{instant:true}); else if(w&&w.sunDir) w.sunDir.set(0.9,0.0,0.4).normalize(); }); await new Promise(r=>setTimeout(r,800)); }
// hide the DOM HUD so no overlay is measured
await p.evaluate(()=>{ for (const id of ['hud','ctl']) { const e=document.getElementById(id); if(e) e.style.display='none'; } document.querySelectorAll('.dh-map,.dh-top,.dh-strip,#gearsel,#hitch').forEach(e=>e.style.display='none'); });
await new Promise(r=>setTimeout(r,300));
const rows=await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390; const rc=new THREE.Raycaster(); rc.far=4000; const out=[];
  const label=(o)=>{ let x=o; while(x){ if(x.name==='cabInterior') return o.name||(o.material&&o.material.name)||'?'; x=x.parent; } let y=o,nm=''; while(y){ if(y.name&&!/^(Scene|Sketchfab_Scene|Sketchfab_model)$/.test(y.name)) nm=y.name; y=y.parent; } return nm||'?'; };
  for(let y=4;y<H;y+=12) for(let x=4;x<W;x+=12){
    rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)),cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    if(!h) continue;
    const m=h.object.material||{};
    out.push([x,y,label(h.object), m.type||'', +(m.map?1:0)]);
  }
  return out;
});
console.log(JSON.stringify(rows));
await p.screenshot({path:'/downloads/surfacemap.png'});
await b.close(); srv.close();
