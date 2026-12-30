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
const out = await p.evaluate(() => {
  const THREE=window.__THREE, T=window.__truck, scene=window.__scene;
  const holder = scene.getObjectByName('cabInterior');
  const res = { holderWorld:null, trimWorld:null, trimFound:false, parts:[] };
  if (holder) { const v=new THREE.Vector3(); holder.getWorldPosition(v); res.holderWorld = [ +v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2) ]; res.holderScale = +holder.scale.x.toFixed(4); res.holderVisible = holder.visible; }
  // find the trim group: an unscaled group whose children are boxes we added
  scene.traverse(o=>{ if (o.isGroup && o.scale.x===1 && o.children.length>=6 && o.children[0].isMesh && o.children[0].geometry && o.children[0].geometry.type==='BoxGeometry' && o.children[0].geometry.parameters.width>2) { res.trimFound=true; const v=new THREE.Vector3(); o.getWorldPosition(v); res.trimWorld=[+v.x.toFixed(2),+v.y.toFixed(2),+v.z.toFixed(2)]; res.trimVisible=o.visible; o.children.forEach(c=>{ const bb=new THREE.Box3().setFromObject(c); res.parts.push({ y0:+bb.min.y.toFixed(2), y1:+bb.max.y.toFixed(2), z0:+bb.min.z.toFixed(2), z1:+bb.max.z.toFixed(2), vis:c.visible }); }); } });
  return res;
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
