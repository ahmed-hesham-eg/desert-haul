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
  const THREE=window.__THREE, cam=window.__camera, T=window.__truck;
  const rowOf=(v)=>{ const q=v.clone().project(cam); return +((1-(q.y+1)/2)*100).toFixed(1); };
  const res={};
  // the gauge quad: its mesh and the display inside it
  const gauge = T.cab && T.cab.gaugeMesh ? T.cab.gaugeMesh : null;
  if (gauge) {
    const bb=new THREE.Box3().setFromObject(gauge);
    res.gauge = { dia:+((T.cab.gaugeDia)||0).toFixed(3), topRow:rowOf(new THREE.Vector3(bb.min.x,bb.max.y,bb.min.z)), botRow:rowOf(new THREE.Vector3(bb.min.x,bb.min.y,bb.min.z)) };
  }
  if (T.cab && T.cab.centreDisplay) {
    const m=T.cab.centreDisplay.mesh; const bb=new THREE.Box3().setFromObject(m);
    res.display = { rows:[rowOf(new THREE.Vector3(bb.min.x,bb.max.y,bb.min.z)), rowOf(new THREE.Vector3(bb.min.x,bb.min.y,bb.min.z))] };
  }
  // the wheel
  let wheel=null; window.__scene.traverse(o=>{ if(!wheel && /^SteeringWheel$/.test(o.name||'')) wheel=o; });
  if (wheel) {
    const bb=new THREE.Box3().setFromObject(wheel);
    const parts=[];
    wheel.traverse(o=>{ if(o.isMesh) parts.push({ n:o.name||'(mesh)', col:'#'+(o.material.color?o.material.color.getHexString():'------'), rough:o.material.roughness }); });
    res.wheel = { parts, topRow:rowOf(new THREE.Vector3(bb.min.x,bb.max.y,bb.min.z)), botRow:rowOf(new THREE.Vector3(bb.min.x,bb.min.y,bb.min.z)),
      widthPct: +(((bb.max.x-bb.min.x))*0).toFixed(1) };
  }
  return res;
});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
