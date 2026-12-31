import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,160)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:70000});
const r=await p.evaluate(()=>{
  const out={ dj:typeof window.DesertJobs, openFn:!!(window.DesertJobs&&window.DesertJobs.open), btn:!!document.getElementById('jobsBtn') };
  try{ const o=window.__JOBS_TEST; }catch(e){}
  return out;
});
// call the page's own handler path
const res=await p.evaluate(()=>{ try{ document.getElementById('jobsBtn').click(); return 'clicked'; }catch(e){ return 'clickerr '+e.message; } });
await new Promise(r=>setTimeout(r,700));
const after=await p.evaluate(()=>({open: !!(window.DesertJobs&&window.DesertJobs.isOpen&&window.DesertJobs.isOpen()), root: !!document.querySelector('#dhJobs,[class*=dhj]'), html:(document.body.innerHTML.match(/dhj[\w-]*/g)||[]).slice(0,5)}));
console.log(JSON.stringify({r,res,after,errs:errs.slice(0,4)},null,1));
await b.close();
