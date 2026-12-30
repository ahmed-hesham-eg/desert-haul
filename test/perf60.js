// 60 s of continuous driving: frame pacing, the CPU time inside the render call, and the
// longest stall. Same machine, same viewport, one run per URL.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root='/workspace/truck-phase0';
const URLQ=process.env.Q||'';
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8139,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
await p.goto('http://127.0.0.1:8139/index.html'+URLQ,{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1500);
for(let i=0;i<10;i++){const m=await p.evaluate(()=>(window.__STATS||{}).camMode);if(m==='cockpit')break;await p.evaluate(()=>document.getElementById('dhCam').click());await sleep(800);}
const out=await p.evaluate(async()=>{
  const r=window.__renderer; const orig=r.render.bind(r); const cpu=[];
  r.render=(s,c)=>{const t0=performance.now();orig(s,c);cpu.push(performance.now()-t0);};
  const gaps=[]; let last=performance.now();
  const tick=()=>{const n=performance.now();gaps.push(n-last);last=n;requestAnimationFrame(tick);};
  requestAnimationFrame(tick);
  window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}));
  const t0=performance.now(); const samples=[];
  while(performance.now()-t0<60000){
    await new Promise(r=>setTimeout(r,500));
    samples.push({t:Math.round(performance.now()-t0), fps:window.__STATS.fps, calls:window.__STATS.calls, tris:window.__STATS.tris, scale:+window.__STATS.renderScale.toFixed(2), kmh:+(window.__truck.speed*3.6).toFixed(0), z:+window.__truck.pos.z.toFixed(0)});
  }
  window.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowUp'}));
  const q=(a,f)=>{const s=[...a].sort((x,y)=>x-y);return +s[Math.min(s.length-1,Math.floor(s.length*f))].toFixed(2);};
  return {frames:cpu.length, cpuMs:{p50:q(cpu,0.5),p95:q(cpu,0.95),max:q(cpu,0.999)},
    gapMs:{p50:q(gaps,0.5),p95:q(gaps,0.95),max:+Math.max(...gaps).toFixed(1)},
    fpsEnd:samples[samples.length-1].fps, scaleEnd:samples[samples.length-1].scale,
    calls:samples[samples.length-1].calls, tris:samples[samples.length-1].tris,
    distTravelled: samples[samples.length-1].z, samples:samples.filter((s,i)=>i%20===0)};
});
console.log(JSON.stringify(out));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
