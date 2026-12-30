// 20 loads, each: tap the start button early, then hit the camera button twice quickly.
// Record whether the game started, whether the truck exists, and any page error.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root=process.env.ROOT||'/workspace/truck-phase0';
const N=Number(process.env.N||10), TAP_AT=Number(process.env.TAP_AT||400);
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8121,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const out=[];
for(let i=0;i<N;i++){
  const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  const errs=[];p.on('pageerror',e=>errs.push(e.message.slice(0,160)));
  await p.goto('http://127.0.0.1:8121/index.html',{waitUntil:'load',timeout:90000});
  await sleep(TAP_AT);
  let tapOk=true;
  // tap where a player taps: the centre of the screen, whatever overlay is on top of it
  try{ await p.mouse.click(422, 229); }catch(e){ tapOk=false; }
  // camera button twice, fast, whatever state the game is in
  for(let k=0;k<2;k++){ try{ await p.evaluate(()=>{const el=document.getElementById('dhCam'); if(el) el.click();}); }catch(_){} await sleep(60); }
  let st=null;
  for(let k=0;k<40;k++){
    await sleep(250);
    st=await p.evaluate(()=>{const S=window.__STATS||{};return {started:S.started,ready:!!window.__READY,truck:!!window.__truck,taps:S.tapsReceived,boot:S.boot,tex:(window.__BOOT||{}).tex,errs:(S.errors||[]).slice(0,1),bar:(document.getElementById('pct')||{}).textContent};}).catch(()=>null);
    if(st&&st.started&&st.truck) break;
  }
  out.push({i,tapOk,errs:errs.slice(0,2),...st});
  await p.close();
}
const bad=out.filter(o=>!o||!o.started||!o.truck);
console.log(JSON.stringify({n:out.length, bad:bad.length, rows:out},null,0));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
