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
const shot = async (name) => { await new Promise(r=>setTimeout(r,500)); await p.screenshot({path:'/downloads/lp-'+name+'.png'}); };
await shot('a-base');
// state B: kill ambient + directional + hemisphere in the whole scene
const saved = await p.evaluate(() => {
  const list=[];
  window.__scene.traverse(o=>{ if(o.isLight && !o.isPointLight){ list.push({o, i:o.intensity}); o.intensity=0; } });
  return list.length;
});
await shot('b-nodir');
await p.evaluate((n) => { let k=0; window.__scene.traverse(o=>{ if(o.isLight && !o.isPointLight && k<n) { o.intensity = (o.isAmbientLight?0.6:0.9); k++; } }); }, saved);
await shot('c-restored');
// state D: exposure
await p.evaluate(() => { if (window.__renderer) window.__renderer.toneMappingExposure = 0.55; });
await shot('d-exposure');
console.log(JSON.stringify({nonPointLights:saved}));
await b.close(); srv.close();
