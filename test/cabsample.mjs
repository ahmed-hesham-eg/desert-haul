// what colour is each interior surface actually rendering as, in the cockpit?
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
// where is each interior mesh on screen, and what material colour does it carry
const pts = await p.evaluate(() => {
  const THREE=window.__THREE, cam=window.__camera, T=window.__truck;
  const out=[];
  const holder = T.cab && T.cab.group ? T.cab.group : null;
  const scan = (root, tag) => { if(!root) return; root.traverse(o=>{
    if(!o.isMesh||!o.material||!o.material.color) return;
    const bb=new THREE.Box3().setFromObject(o); const c=bb.getCenter(new THREE.Vector3());
    const v=c.clone().project(cam);
    if (Math.abs(v.x)>0.95||Math.abs(v.y)>0.95||v.z>1) return;
    out.push({ tag, n:o.name||'(mesh)', sx:+((v.x+1)/2*844).toFixed(0), sy:+((1-(v.y+1)/2)*390).toFixed(0),
      col:'#'+o.material.color.getHexString(), y:+c.y.toFixed(2), z:+c.z.toFixed(2) });
  }); };
  scan(T.cab && T.cab.group, 'interior');
  return out.slice(0,60);
});
const shot = await p.screenshot({ encoding:'base64' });
console.log(JSON.stringify({pts, shot}, null, 1));
await b.close(); srv.close();
