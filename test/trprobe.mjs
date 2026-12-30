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
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,3000)); await p.keyboard.up('ArrowUp');
const out=await p.evaluate(()=>{
  const THREE=window.__THREE, sc=window.__scene, t=window.__truck;
  const res=[]; const v=new THREE.Vector3();
  sc.traverse(o=>{ if(!/trailer|semi|hitch/i.test(o.name||'')) return;
    o.updateWorldMatrix(true,false);
    const w=new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    let chainVis=true, q=o; while(q){ if(q.visible===false) chainVis=false; q=q.parent; }
    res.push({name:o.name, type:o.type, vis:o.visible, chainVis, z:+w.z.toFixed(1), parent:o.parent?o.parent.name:''}); });
  return {found:res.slice(0,20), isTrailerPivotSame: res.some(r=>r.name===t.trailerPivot.name), pivotName:t.trailerPivot.name, pivotParent:t.trailerPivot.parent.name};
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
