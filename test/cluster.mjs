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
const out = await p.evaluate(() => {
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const proj=(v)=>{const q=v.clone().project(cam); return [Math.round((q.x*0.5+0.5)*844), Math.round((-q.y*0.5+0.5)*390)];};
  const boxes={};
  scene.traverse(o=>{
    if(!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
    let n=o, nm=''; while(n && !nm){ nm=n.name||''; n=n.parent; }
    if(!/Gauge_Faces|Needle_/.test(nm)) return;
    const pos=o.geometry.attributes.position; const v=new THREE.Vector3(); const xs=[],ys=[];
    for(let i=0;i<pos.count;i+=3){ v.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld); const s=proj(v); xs.push(s[0]); ys.push(s[1]); }
    const k=nm; const bb=boxes[k]||(boxes[k]={x0:1e9,x1:-1e9,y0:1e9,y1:-1e9});
    bb.x0=Math.min(bb.x0,...xs); bb.x1=Math.max(bb.x1,...xs); bb.y0=Math.min(bb.y0,...ys); bb.y1=Math.max(bb.y1,...ys);
  });
  const dom={};
  document.querySelectorAll('#wheel, #hud, .dh-steer, .panel, #panel').forEach(e=>{ if(!e.getBoundingClientRect) return; const r=e.getBoundingClientRect(); dom[e.id||e.className]=[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)]; });
  return {boxes, dom};
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
