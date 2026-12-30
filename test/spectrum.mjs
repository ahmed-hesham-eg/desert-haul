import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT='/workspace/tp-fresh';
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.glb':'model/gltf-binary','.ogg':'audio/ogg','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.wasm':'application/wasm','.json':'application/json','.webmanifest':'application/manifest+json'};
const srv=http.createServer((q,s)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=path.join(ROOT,u==='/'?'/index.html':u);if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);s.end('nf');return;}s.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(f).pipe(s);});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--autoplay-policy=no-user-gesture-required']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,deviceScaleFactor:1});
// tap whatever connects to the destination: that node is the master mix
await p.evaluateOnNewDocument(() => {
  const oc = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    const r = oc.call(this, dest, ...rest);
    try {
      if (dest && this.context && dest === this.context.destination && !window.__an) {
        const an = this.context.createAnalyser();
        an.fftSize = 16384; an.smoothingTimeConstant = 0;
        oc.call(this, an);
        window.__an = an; window.__actx = this.context;
      }
    } catch (e) {}
    return r;
  };
});
await p.goto(`http://127.0.0.1:${port}/index.html`,{waitUntil:'domcontentloaded',timeout:60000});
await p.waitForFunction('window.__READY === true',{timeout:90000});
const go=await p.evaluate(()=>{const r=document.getElementById('go').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
await p.mouse.click(go.x,go.y); await p.waitForFunction('window.__STATS && window.__STATS.started === true',{timeout:20000});
await new Promise(r=>setTimeout(r,1200));
// full load: hold the gas, and pin rpm and road speed so the audio sees a steady 1500 rpm at rest
await p.keyboard.down('ArrowUp');
await p.evaluate(()=>{
  const T=window.__truck;
  for (const [k,v] of [['rpm',1500],['speed',0],['shiftLoad',1]])
    Object.defineProperty(T,k,{get:()=>v,set:()=>{},configurable:true});
  window.__sample = async (frames=50) => {
    const an=window.__an, ctx=window.__actx;
    if(!an) return {err:'no analyser'};
    const n=an.frequencyBinCount, df=ctx.sampleRate/an.fftSize;
    const acc=new Float64Array(n), buf=new Float32Array(n);
    for(let i=0;i<frames;i++){ await new Promise(r=>requestAnimationFrame(r)); an.getFloatFrequencyData(buf);
      for(let k=0;k<n;k++) acc[k]+=Math.pow(10,buf[k]/10); }
    for(let k=0;k<n;k++) acc[k]/=frames;
    const band=(f0,f1)=>{let s=0;for(let k=0;k<n;k++){const f=k*df;if(f>=f0&&f<=f1)s+=acc[k];}return +(10*Math.log10(s+1e-30)).toFixed(2);};
    let best=0,bf=0; for(let k=0;k<n;k++){const f=k*df;if(f>=30&&f<=120&&acc[k]>best){best=acc[k];bf=f;}}
    const bands={}; for(const [a,c] of [[20,40],[40,60],[60,80],[80,120],[120,160],[120,200],[200,400],[40,160],[30,120],[40,200]]) bands[a+'-'+c]=band(a,c);
    const top=[]; for(let k=0;k<n;k++){const f=k*df;if(f>=20&&f<=200) top.push([+f.toFixed(1), +Math.round(10*Math.log10(acc[k]+1e-30))]);}
    top.sort((x,y)=>y[1]-x[1]);
    return {engineBand30_120:band(30,120), band60_80:band(60,80), peakHz:+bf.toFixed(1), binHz:+df.toFixed(2),
            bins60_80:Math.round(20/df), state:ctx.state, bands, topBins:top.slice(0,8)};
  };
  window.__setEng = (id) => { const el=document.querySelector('#engseg button[data-eng="'+id+'"]'); if(!el) return 'no button'; el.click(); return id; };
});
const out={};
for (const id of ['stock','heavy']) {
  await p.evaluate((i)=>window.__setEng(i), id);
  await new Promise(r=>setTimeout(r,1800));
  out[id]=await p.evaluate(()=>window.__sample(50));
}
out.diffEngineBand=+(out.heavy.engineBand30_120-out.stock.engineBand30_120).toFixed(2);
out.diffBand60_80=+(out.heavy.band60_80-out.stock.band60_80).toFixed(2);
out.profiles=await p.evaluate(()=>{const T=window.__truck;return {gov:T.dl&&T.dl.engine&&T.dl.engine.rpmGov, id:T.dl&&T.dl.engine&&T.dl.engine.id};});
console.log(JSON.stringify(out,null,1));
await b.close(); srv.close();
