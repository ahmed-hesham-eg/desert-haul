// Cockpit framing on the test track: the same measure the game is signed off against.
const puppeteer=require('puppeteer-core');const http=require('http'),fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MIME={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.ogg':'audio/ogg','.svg':'image/svg+xml'};
const root='/workspace/truck-phase0'; const OUT='/tmp/track'; fs.mkdirSync(OUT,{recursive:true});
const srv=http.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';fs.readFile(path.join(root,u),(e,d)=>{if(e){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'application/octet-stream'});s.end(d);});});
(async()=>{await new Promise(r=>srv.listen(8137,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',ignoreDefaultArgs:['--enable-automation'],args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--mute-audio']});
const p=await b.newPage();await p.setViewport({width:844,height:390,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const errs=[];p.on('pageerror',e=>errs.push(e.message.slice(0,160)));
await p.goto('http://127.0.0.1:8137/index.html?track=1',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
await p.click('#go');await sleep(1500);
for(let i=0;i<10;i++){const m=await p.evaluate(()=>(window.__STATS||{}).camMode);if(m==='cockpit')break;await p.evaluate(()=>document.getElementById('dhCam').click());await sleep(800);}
await p.evaluate(()=>{window.__FREEZE=true;});
await sleep(1500);
const du=await p.evaluate(()=>{window.__renderer.render(window.__scene,window.__camera);return window.__renderer.domElement.toDataURL('image/png');});
fs.writeFileSync(path.join(OUT,'track-cockpit.png'),Buffer.from(du.split(',')[1],'base64'));
const info=await p.evaluate(()=>({track:!!window.__TRACK, pos:[+window.__truck.pos.x.toFixed(2),+window.__truck.pos.z.toFixed(2)], calls:window.__STATS.calls, tris:window.__STATS.tris, errs:(window.__STATS.errors||[]).slice(0,2)}));
console.log(JSON.stringify({info,errs}));
await b.close();srv.close();})().catch(e=>{console.error('FAIL',e.message);srv.close();process.exit(1);});
