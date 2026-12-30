import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-clean2';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,1500));
const out=await p.evaluate(()=>{
  const g=(id)=>{const e=document.getElementById(id); if(!e) return null; const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); return {x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1),display:cs.display};};
  const icons=document.querySelector('.dh-icons'); const ir=icons?icons.getBoundingClientRect():null;
  return { gL:g('gL'), gR:g('gR'), strip:{spd:document.getElementById('dhStripSpd').textContent, gear:document.getElementById('dhStripGear').textContent, rpm:document.getElementById('dhStripRpm').textContent},
    icons: ir?{x:+ir.x.toFixed(1),y:+ir.y.toFixed(1),right:+ir.right.toFixed(1),n:icons.querySelectorAll('.dh-ico').length}:null,
    map:g('dhMap'), card:g('dhMission') };
});
await p.screenshot({path:'/tmp/strip.png'});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
