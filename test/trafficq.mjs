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
await new Promise(r=>setTimeout(r,2000));
const out=await p.evaluate(async ()=>{
  const THREE=window.__THREE, w=window.__world, scene=window.__scene, cam=window.__camera, T=window.__truck;
  const fog={};
  for (const pr of ['dawn','noon','dusk','night']) {
    w.timeOfDay.set(pr,{instant:true});
    await new Promise(r=>requestAnimationFrame(r));
    const d=scene.fog?scene.fog.density:null;
    // FogExp2: f = 1 - exp(-(density*D)^2); solve for f=0.99
    const d99 = d ? Math.sqrt(3.0/ (d*d) * 1.0 ) : null;   // (density*D)^2 = 3 -> f = 0.95
    const f2000 = d ? 1 - Math.exp(-Math.pow(d*2000,2)) : null;
    fog[pr]={density:d, fogAt2000m:+f2000.toFixed(4), fog99m: d? Math.round(Math.sqrt(3.0)/(d)) : null};
  }
  w.timeOfDay.set('dusk',{instant:true});
  await new Promise(r=>requestAnimationFrame(r));
  const tr=w.traffic;
  const bodies=tr?tr.bodies.map(b=>({kind:b.kind,lat:+b.lat.toFixed(2),v:+b.v.toFixed(1),va:+(b.va||0).toFixed(1),s:Math.round(b.s),gap:b.gap?+b.gap.toFixed(1):null})):[];
  const lats=bodies.map(b=>b.lat);
  const speeds=bodies.map(b=>b.v);
  // nearest ahead: project it in the chase camera
  const W=844,H=390;
  const proj=(v)=>{const q=v.clone().project(cam);return [Math.round((q.x*0.5+0.5)*W), Math.round((-q.y*0.5+0.5)*H)];};
  let best=null;
  if (tr) for (const bb of bodies) {
    const bd = tr.bodies.find(x=>x===bb.__raw);
  }
  // use raw bodies for world positions
  const rows=[];
  if (tr) for (const raw of tr.bodies) {
    const P = w.centreQuery ? w.centreQuery(raw.s) : null;
    rows.push({kind:raw.kind, lat:+raw.lat.toFixed(2), s:Math.round(raw.s)});
  }
  return {fog, trafficCount: bodies.length, latMin: Math.min(...lats), latMax: Math.max(...lats),
          speedMin: Math.min(...speeds), speedMax: Math.max(...speeds), sample: bodies.slice(0,5),
          truckYaw:+T.yaw.toFixed(2), truckRoadZ:Math.round(T.roadZ)};
});
console.log(JSON.stringify(out));
await new Promise(r=>setTimeout(r,800));
await p.screenshot({path:'/downloads/v68-traffic-dusk.png'});
await b.close(); srv.close();
