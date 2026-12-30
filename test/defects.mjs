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
const modes = await p.evaluate(()=>Array.from(document.querySelectorAll('#panel [data-cam]')).map(b=>b.dataset.cam));
const out = {modes, shots:{}};
for (const m of modes) {
  await p.evaluate((m)=>{ const btn=document.querySelector('#panel [data-cam="'+m+'"]'); if(btn) btn.click(); }, m);
  await new Promise(r=>setTimeout(r,700));
  const probe = await p.evaluate(()=>{
    const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
    const W=844,H=390; const rc=new THREE.Raycaster(); rc.far=5000;
    const nameOf=(o)=>{let n=o,nm='';while(n&&!nm){nm=n.name||'';n=n.parent;}return nm;};
    const hits={};
    // the region the user reported, scaled from his 1600x720 to this frame
    for (let y=185;y<=220;y+=5) for (let x=320;x<=410;x+=6) {
      rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)), cam);
      const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
      const k=h?nameOf(h.object):'none'; hits[k]=(hits[k]||0)+1;
    }
    return {cam:cam.position.toArray().map(v=>+v.toFixed(1)), hits};
  });
  const f='/downloads/def-'+m+'.png'; await p.screenshot({path:f});
  out.shots[m]={file:f, probe};
}
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
