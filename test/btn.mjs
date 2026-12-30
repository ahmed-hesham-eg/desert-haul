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
await p.evaluate(() => { document.querySelectorAll('#wheel, #hud, .dh-steer, #hitch, #gearsel, .panel, #panel, .topright, #topright').forEach(e => { e.style.display = 'none'; }); });
await new Promise(r=>setTimeout(r,300));
const levels=['0.35','0.55','0.75','0.95'];
for (const lv of levels) {
  await p.evaluate((lv)=>{ const s=window.__scene; s.traverse(o=>{ if(/^wheelButton/.test(o.name)) o.material.color.setScalar(parseFloat(lv)); }); }, lv);
  await new Promise(r=>setTimeout(r,200));
  await p.screenshot({path:'/downloads/btn-'+lv+'.png'});
}
// where are the buttons on screen, and are they occluded
const info = await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const rc=new THREE.Raycaster(); rc.far=4000; const out=[];
  scene.traverse(o=>{ if(!/^wheelButton/.test(o.name)) return;
    const c=o.getWorldPosition(new THREE.Vector3()); const q=c.clone().project(cam);
    const sx=Math.round((q.x*0.5+0.5)*844), sy=Math.round((-q.y*0.5+0.5)*390);
    rc.setFromCamera(new THREE.Vector2((sx/844)*2-1, 1-2*(sy/390)), cam);
    const h=rc.intersectObjects(scene.children,true).filter(o2=>o2.object.visible)[0];
    out.push({name:o.name, screen:[sx,sy], firstHit:h?h.object.name:'none'});
  });
  return out;
});
console.log(JSON.stringify(info));
await b.close(); srv.close();
