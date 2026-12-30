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
await p.evaluate(()=>{ const btn=document.querySelector('#panel [data-cam="orbit"]'); if(btn) btn.click(); });
await new Promise(r=>setTimeout(r,600));
await p.mouse.move(422,200); await p.mouse.down(); await p.mouse.move(600,200,{steps:12}); await p.mouse.up();
await new Promise(r=>setTimeout(r,900));
const out = await p.evaluate(()=>{
  const THREE=window.__THREE, scene=window.__scene, cam=window.__camera, T=window.__truck; scene.updateMatrixWorld(true);
  const W=844,H=390; const rc=new THREE.Raycaster(); rc.far=5000;
  const trim = T.cab && T.cab.trim;
  const inTrim=(o)=>{ let n=o; while(n){ if(n===trim) return true; n=n.parent; } return false; };
  const nameOf=(o)=>{let n=o,nm='';while(n&&!nm){nm=n.name||'';n=n.parent;}return nm||'(anon)';};
  const trimHits=[]; const other={};
  for (let y=150;y<=260;y+=4) for (let x=250;x<=620;x+=4) {
    rc.setFromCamera(new THREE.Vector2((x/W)*2-1,1-2*(y/H)), cam);
    const h=rc.intersectObjects(scene.children,true).filter(o=>o.object.visible)[0];
    if(!h) continue;
    if(inTrim(h.object)) trimHits.push([x,y,nameOf(h.object)]);
    else { const k=nameOf(h.object); other[k]=(other[k]||0)+1; }
  }
  let bb=null;
  if(trimHits.length){ const xs=trimHits.map(a=>a[0]), ys=trimHits.map(a=>a[1]);
    bb={x:[Math.min(...xs),Math.max(...xs)], y:[Math.min(...ys),Math.max(...ys)], n:trimHits.length, meshes:[...new Set(trimHits.map(a=>a[2]))]}; }
  return {trimVisible: trim?trim.visible:null, trimHits: bb, other};
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
