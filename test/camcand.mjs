// cockpit camera candidate: fov 38.1, pitch 2.49 down, eye height solved so the dash top lands at 56.8%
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
await p.keyboard.press('c'); await new Promise(r=>setTimeout(r,900));
const FOV=38.1, PITCH=2.49, EZ=6.045, EX=0.568;
const setEye = (y) => p.evaluate(([y,PITCH,EZ,EX,FOV]) => {
  const t=Math.tan(PITCH*Math.PI/180);
  window.__CAB_FOV = FOV;
  window.__CAB_EYE = { x:EX, y, z:EZ, tx:EX, ty:y-20*t, tz:EZ+20 };
}, [y,PITCH,EZ,EX,FOV]);
// measure: horizon = the row where sky meets the far ground at the centre column; dash top = first
// dark row below the middle where the dash begins
const measure = async () => {
  const buf = await p.screenshot({ encoding:'binary' });
  const fs2=await import('node:fs'); fs2.writeFileSync('/tmp/cand.png', buf);
  const { execSync } = await import('node:child_process');
  const out = execSync("python3 - <<'PY'\nfrom PIL import Image\nim=Image.open('/tmp/cand.png').convert('RGB')\nw,h=im.size\ncol=w//2\n# horizon: biggest vertical gradient in the upper half at this column\nbest=(0,0)\nfor y in range(1,h//2):\n    a=im.getpixel((col,y-1)); b=im.getpixel((col,y))\n    d=abs(a[0]-b[0])+abs(a[1]-b[1])+abs(a[2]-b[2])\n    if d>best[0]: best=(d,y)\nhorizon=best[1]/h\n# dash top: scan down from 30% for the first sustained dark run (mean<70) of 6 rows\ndash=None\nfor y in range(int(h*0.30), h-8):\n    vals=[sum(im.getpixel((x,y)))/3 for x in range(w//2-40, w//2+40, 4)]\n    if sum(vals)/len(vals) < 70:\n        ok=True\n        for k in range(1,6):\n            v2=[sum(im.getpixel((x,y+k)))/3 for x in range(w//2-40, w//2+40, 4)]\n            if sum(v2)/len(v2) >= 70: ok=False; break\n        if ok: dash=y/h; break\nprint('%.4f %.4f' % (horizon, dash if dash else -1))\nPY", {shell:'/bin/bash'}).toString().trim();
  const [hz, dp] = out.split(' ').map(Number);
  return { horizonPct: +(hz*100).toFixed(1), dashPct: +(dp*100).toFixed(1), bandPct: +((dp-hz)*100).toFixed(1) };
};
const out = {};
for (const y of [2.579, 2.45, 2.30, 2.15, 2.00]) {
  await setEye(y);
  await new Promise(r=>setTimeout(r,700));
  out['eyeY'+y] = await measure();
  await p.screenshot({ path: '/downloads/cam-cand-'+y+'.png' });
}
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
