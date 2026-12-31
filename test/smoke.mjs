// POST-BUILD SMOKE GATE: the only check that exercises the artefact instead of inspecting it.
// Four greps passed a file that could not dress (v96: "DRESS failed at add: kitWheel is not
// defined") and shipped a bare cab. This loads the built tree headless, starts the game, enters
// the cockpit, and fails if the kit did not dress or if any stage reported a failure.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import {createHash} from 'node:crypto';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1600,height:720,deviceScaleFactor:1});
const logs=[]; p.on('console',m=>logs.push(m.text())); p.on('pageerror',e=>logs.push('PAGEERROR '+String(e)));
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,3500));
await b.close(); srv.close();
// THE CAMERA IS PART OF THE ARTEFACT. QA saw the eye land at 0.24, 0.516 and 0.568 on
// different loads of identical bytes, and the 0.24 load is the one where the model's shell
// fills the frame - so an eye that is not where the build says it is makes every composition
// measurement worthless. eyeFit is window.__CAB_EYE || {x:0.568,...}, so 0.568 with the
// override unset is the only correct reading.
const eye = logs.find(t=>t.startsWith('CLEARAROUND at eye world'));
const dressed = logs.find(t=>t.startsWith('CABKIT dressed'));
const failed = logs.filter(t=>/DRESS failed|CABKIT failed|PART skipped|DIAL skipped|PAGEERROR/.test(t));
// Name the bytes this gate actually loaded. The BUILD line is appended to the bundle AFTER the
// gate runs (it has to be, or the byte count changes underneath it), so the gate cannot print it.
// md5 + size here is the artefact's identity, and it is what the deploy ledger is compared against.
const bpath = path.join(ROOT, 'bundle.js');
const bbuf = fs.readFileSync(bpath);
console.log('smoke: loaded bundle.js md5 ' + createHash('md5').update(bbuf).digest('hex') + ' bytes ' + bbuf.length);
const build = logs.find(t=>t.startsWith('BUILD '));
if (build) console.log('smoke: ' + build);
if (!dressed) { console.log('SMOKE FAIL: CABKIT dressed never printed - the cab is bare'); failed.forEach(f=>console.log('  ' + f)); process.exit(1); }
if (failed.length) { console.log('SMOKE FAIL: ' + failed.length + ' failure line(s)'); failed.forEach(f=>console.log('  ' + f)); process.exit(1); }
if (!eye) { console.log('SMOKE FAIL: no CLEARAROUND eye line - the camera was never placed'); process.exit(1); }
if (!/eye world 0\.568,/.test(eye)) { console.log('SMOKE FAIL: the eye is not at x 0.568: ' + eye); process.exit(1); }
if (!/__CAB_EYE unset/.test(eye)) { console.log('SMOKE FAIL: __CAB_EYE was set, so this load is an override, not a build: ' + eye); process.exit(1); }
console.log('smoke: ' + eye);
console.log('SMOKE PASS: ' + dressed);
