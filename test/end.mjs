import puppeteer from 'puppeteer-core';
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
const p=await b.newPage(); await p.setViewport({width:844,height:390,isMobile:true,hasTouch:true});
const errs=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,150));}); p.on('pageerror',e=>errs.push('pe:'+String(e).slice(0,150)));
await p.goto('http://127.0.0.1:8123/?cb='+Date.now(),{waitUntil:'domcontentloaded'});
await p.waitForFunction('window.__READY===true',{timeout:60000});
await p.evaluate(()=>{ if(window.__startGame) window.__startGame(); });
await new Promise(r=>setTimeout(r,900));
// a REAL report out of the model, then the seam the game uses
const rep=await p.evaluate(()=>{
  const r=window.__RUN; if(!r) return null;
  const out = r.finish ? r.finish({ t: 260, odometer: 2000, litresUsed: 5.2 }) : null;
  const rep = out || r.report;
  document.dispatchEvent(new CustomEvent('dh:run-end', { detail: rep }));
  return rep ? {keys:Object.keys(rep).length, condition:rep.condition, payout:rep.payout, net:rep.net, floored:rep.floored, delivered:rep.delivered, title:rep.title, accepted:rep.accepted} : null;
});
await new Promise(r=>setTimeout(r,700));
const direct=await p.evaluate(()=>{
  const r=window.__RUN; const rep=r&&(r.report||null);
  const out={hasShowEnd: !!(window.DesertHud&&window.DesertHud.showEnd), called:false, err:null, ret:null};
  if(out.hasShowEnd&&rep){ try{ out.ret=String(window.DesertHud.showEnd(rep)); out.called=true; }catch(e){ out.err=String(e).slice(0,160); } }
  return out;
});
await new Promise(r=>setTimeout(r,900));
const dom=await p.evaluate(()=>{const t=document.body.innerText||''; const m=t.match(/DELIVERED[\s\S]{0,400}/); return {hasEnd: /CONDITION|PAYOUT|FAULTS/i.test(t), text:(m?m[0]:t.slice(0,300)).replace(/\n+/g,' | ').slice(0,300)};});
await p.screenshot({path:'/downloads/end-live-v141.png'});
console.log(JSON.stringify({rep,dom,errs:errs.slice(0,4)},null,1));
await b.close();
