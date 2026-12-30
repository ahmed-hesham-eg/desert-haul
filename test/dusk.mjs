// the same frame at daylight and at a dusk exposure that puts our sky on his
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
await p.evaluate(() => { document.querySelectorAll('#wheel, #hud, .dh-steer, #hitch, #gearsel, #panel, .panel').forEach(e => { e.style.display='none'; }); });
await new Promise(r=>setTimeout(r,400));
await p.screenshot({path:'/downloads/cmp-day.png'});
// dusk: sun and hemi down, exposure down, until the sky lands near his 101
for (const [tag, sunK, hemiK, exp] of [['dusk-a',0.30,0.35,1.0],['dusk-b',0.22,0.28,0.75],['dusk-c',0.16,0.22,0.60]]) {
  await p.evaluate(([sunK,hemiK,exp]) => {
    window.__scene.traverse(o=>{
      if (o.isDirectionalLight) { o.userData.i0 = o.userData.i0 ?? o.intensity; o.intensity = o.userData.i0 * sunK; }
      if (o.isHemisphereLight && !o.userData.cab) { o.userData.i0 = o.userData.i0 ?? o.intensity; o.intensity = o.userData.i0 * hemiK; }
    });
    if (window.__renderer) window.__renderer.toneMappingExposure = exp;
  }, [sunK,hemiK,exp]);
  await new Promise(r=>setTimeout(r,500));
  await p.screenshot({path:'/downloads/cmp-'+tag+'.png'});
}
console.log('ok');
await b.close(); srv.close();
