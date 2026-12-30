// Does the drawn trailer lean when the cab leans? Sample the world tilt of the trailer and of
// the cab through a hard turn and a brake application. If the trailer is still inside cabPivot
// its tilt will track the cab's; if it is on the model root it stays near zero.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS.started===true',{timeout:20000});
await new Promise(r=>setTimeout(r,600));
const parentOf=await p.evaluate(()=>{const t=window.__truck; const w=t.trailerWrap; return {hasWrap:!!w, parent:w&&w.parent?w.parent.name:'none', inCab:!!(w&&t.cabPivot&&(()=>{let q=w;while(q){if(q===t.cabPivot)return true;q=q.parent;}return false;})())};});
const sample=()=>p.evaluate(()=>{
  const THREE=window.__THREE,t=window.__truck,w=t.trailerWrap; if(!w) return null;
  w.updateWorldMatrix(true,false);
  const q=new THREE.Quaternion(); w.getWorldQuaternion(q);
  const up=new THREE.Vector3(0,1,0).applyQuaternion(q);          // trailer's own up, in world
  const tilt=Math.acos(Math.min(1,up.y))*57.2958;
  const right=new THREE.Vector3(1,0,0).applyQuaternion(q);
  return {tilt:+tilt.toFixed(2), upX:+up.x.toFixed(3), upZ:+up.z.toFixed(3),
    roll:+(t.roll*57.2958).toFixed(2), pitch:+(t.pitch*57.2958).toFixed(2), speed:+(t.speed*3.6).toFixed(1)};
});
const series=[];
await p.keyboard.down('ArrowUp'); await new Promise(r=>setTimeout(r,3500));
for(let i=0;i<12;i++){ await new Promise(r=>setTimeout(r,120)); series.push(await sample()); }
await p.keyboard.down('ArrowLeft');
for(let i=0;i<22;i++){ await new Promise(r=>setTimeout(r,120)); series.push(await sample()); }
await p.keyboard.up('ArrowLeft');
await p.keyboard.up('ArrowUp'); await p.keyboard.down('s');
for(let i=0;i<12;i++){ await new Promise(r=>setTimeout(r,120)); series.push(await sample()); }
await p.keyboard.up('s');
const clean=series.filter(Boolean);
const maxTilt=Math.max(...clean.map(s=>s.tilt));
const maxRoll=Math.max(...clean.map(s=>Math.abs(s.roll)));
const maxPitch=Math.max(...clean.map(s=>Math.abs(s.pitch)));
// correlation between cab roll and trailer lateral tilt
const roll=clean.map(s=>s.roll), lat=clean.map(s=>Math.asin(Math.max(-1,Math.min(1,s.upX)))*57.2958);
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const mr=mean(roll), ml=mean(lat);
let num=0,dr=0,dl=0; for(let i=0;i<roll.length;i++){ num+=(roll[i]-mr)*(lat[i]-ml); dr+=(roll[i]-mr)**2; dl+=(lat[i]-ml)**2; }
const corr=(dr>0&&dl>0)? +(num/Math.sqrt(dr*dl)).toFixed(3) : null;
console.log(JSON.stringify({parentOf, maxTrailerTilt:maxTilt, maxCabRoll:maxRoll, maxCabPitch:maxPitch, corrCabRollToTrailerLateral:corr, samples:clean.length, tail:clean.slice(-4)},null,1));
await b.close(); srv.close();
