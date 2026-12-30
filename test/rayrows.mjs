// what is actually at each row of our cockpit frame? name the mesh, by raycast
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
const probe = () => p.evaluate(() => {
  const THREE=window.__THREE, cam=window.__camera, scene=window.__scene;
  const rc=new THREE.Raycaster(); rc.far=4000;
  const chain=(o)=>{ const names=[]; let n=o; while(n && names.length<6){ names.push(n.name||'(unnamed)'); n=n.parent; } return names.join(' < '); };
  const rows=[];
  for (const pct of [10,20,30,39.5,45,50,60,70,80,90]) {
    const ndcY = 1 - 2*(pct/100);
    rc.setFromCamera(new THREE.Vector2(0, ndcY), cam);
    const hits = rc.intersectObjects(scene.children, true).filter(h=>h.object.visible);
    rows.push({ row:pct, hit: hits.length? chain(hits[0].object) : 'nothing', dist: hits.length? +hits[0].distance.toFixed(2) : null });
  }
  return { fov:cam.fov, pitchDeg: null, rows };
});
const a = await probe();
console.log("CURRENT", JSON.stringify(a));
await p.evaluate(() => { const T=window.__truck; const P=2.00; window.__CAB_EYE = { x:0.568, y:2.5795, z:6.045, tx:0.568, ty:2.5795-20*Math.tan(P*Math.PI/180), tz:6.045+20 }; });
await new Promise(r=>setTimeout(r,700));
const bb = await probe();
await p.screenshot({path:'/downloads/cockpit-pitch2.png'});
console.log(JSON.stringify({current:a, pitch2:bb},null,1));
await b.close(); srv.close();
