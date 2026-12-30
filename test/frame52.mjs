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
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,1200));
await p.screenshot({path:'/downloads/v52-cockpit.png'});
const info = await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera; scene.updateMatrixWorld(true);
  const W=844,H=390;
  const proj=(v)=>{const q=v.clone().project(cam); return [Math.round((q.x*0.5+0.5)*W), Math.round((-q.y*0.5+0.5)*H)];};
  const out={ meshes:[], dom:[] };
  scene.traverse(o=>{
    if(!o.isMesh||!o.geometry||!o.geometry.attributes) return;
    let n=o,nm=''; while(n&&!nm){nm=n.name||'';n=n.parent;}
    if(!/Gauge_Faces|Needle_|Cluster|Dial|dash_display|panel/i.test(nm)) return;
    const bx=new THREE.Box3().setFromObject(o); const c=bx.getCenter(new THREE.Vector3());
    out.meshes.push({name:nm, mesh:o.name||'(anon)', centre:c.toArray().map(v=>+v.toFixed(3)), screen:proj(c)});
  });
  // DOM elements that could be the D3 panel or the cluster
  document.querySelectorAll('body *').forEach(e=>{
    const id=(e.id||'')+' '+(e.className&&e.className.baseVal!==undefined?e.className.baseVal:e.className||'');
    if(!/d3|gear|cluster|panel|dhClusterMid/i.test(id)) return;
    const r=e.getBoundingClientRect();
    if(r.width<4||r.height<4) return;
    out.dom.push({id:id.trim().slice(0,40), rect:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)], text:(e.textContent||'').trim().slice(0,20)});
  });
  return out;
});
console.log(JSON.stringify(info,null,1));
await b.close(); srv.close();
