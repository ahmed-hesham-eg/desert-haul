import puppeteer from 'puppeteer-core';
import fs from 'fs';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:320,height:180,deviceScaleFactor:1});
const out={};
try{
  await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
  await p.waitForFunction('window.__READY===true',{timeout:150000});
  out.m = await p.evaluate(()=>{
    const P=window.__path, rows=[];
    for (const arc of [200,600,1000,1026,1400,1900]) {
      for (const off of [0,3,5,10,20,50,100]) {
        const q=P.pathPlace(arc, off);
        const n=P.nearest(q.x, q.z);
        rows.push({arc, off, got:+n.dist.toFixed(1), err:+(n.dist-arc).toFixed(1), lat:+n.d.toFixed(1)});
      }
    }
    return rows;
  });
}catch(e){ out.error=String(e&&e.message||e).slice(0,200); }
fs.writeFileSync('/tmp/p14.json', JSON.stringify(out,null,1));
console.log('done'); await b.close();
