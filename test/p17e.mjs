import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:1598,height:719,deviceScaleFactor:1});
const out={errs:[]};
p.on('console',m=>{if(m.type()==='error')out.errs.push(m.text().slice(0,120));});
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  const go=await p.evaluate(()=>{const e=document.getElementById('go');const r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};});
  await p.mouse.click(go.x,go.y);
  await new Promise(r=>setTimeout(r,1200));
  await p.keyboard.press('c');
  await new Promise(r=>setTimeout(r,2500));
  out.probe = await p.evaluate(()=>{ try{ const m=window.__MIRRORS; if(!m||!m.probe) return {noGlobal:true};
    const r=m.probe(); return {mapIsRt:r.mapIsRt, sameMaterial:r.sameMaterial, rt: r.rtStats?{mean:r.rtStats.mean,min:r.rtStats.min,max:r.rtStats.max,rowMeans:r.rtStats.rowMeans}:null}; }catch(e){ return {err:String(e&&e.message)}; } });
  await p.screenshot({path:'/downloads/mirror-gain5.png'});
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p17e.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
