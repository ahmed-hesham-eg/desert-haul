const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1800);
  await p.evaluate(() => { const el = document.querySelector('#brake');
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, bubbles: true })); });
  await sleep(2200);
  await p.evaluate(() => { const el = document.querySelector('#brake');
    el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, bubbles: true })); });
  const res = await p.evaluate((TARGET) => {
    const TH = window.__THREE, cam = window.__camera, scene = window.__scene;
    scene.updateMatrixWorld(true);
    const rig = new TH.Box3().setFromObject(window.__TRUCK_ROOT);
    const C = rig.getCenter(new TH.Vector3());
    const dir = new TH.Vector3(-0.44, 0.27, 0.86).normalize();   // front-left, raised
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const widthAt = (k) => {
      cam.position.copy(C.clone().add(dir.clone().multiplyScalar(k)));
      cam.up.set(0,1,0); cam.lookAt(C.x, C.y + 0.6, C.z); cam.updateMatrixWorld(true);
      cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const x of [rig.min.x, rig.max.x]) for (const y of [rig.min.y, rig.max.y]) for (const z of [rig.min.z, rig.max.z]) {
        const s = proj(new TH.Vector3(x, y, z)); if (s[0]<x0)x0=s[0]; if (s[0]>x1)x1=s[0]; if (s[1]<y0)y0=s[1]; if (s[1]>y1)y1=s[1]; }
      return { x0, x1, y0, y1, w: x1-x0, h: y1-y0 };
    };
    let lo = 6, hi = 90, m = widthAt(hi);
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2, w = widthAt(mid).w;
      if (!isFinite(w) || w > TARGET) lo = mid; else hi = mid;
    }
    const kk = hi; m = widthAt(kk);
    let k = kk;
    window.__FREEZE = true;
    const R = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
    const br = [];
    document.querySelectorAll('body *').forEach((el) => { const r = el.getBoundingClientRect();
      if (r.width > 6 && r.height > 6 && r.right > 1480 && r.top > 540) {
        br.push({ id: el.id, cls: (typeof el.className === 'string' ? el.className : '').slice(0, 26), tag: el.tagName, txt: (el.textContent||'').trim().slice(0,10), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }); } });
    return { k: +k.toFixed(2), rigW: +m.w.toFixed(1), rigH: +m.h.toFixed(1), share: +(m.w/1600).toFixed(3),
             rigBox: { min: rig.min.toArray().map(v=>+v.toFixed(1)), max: rig.max.toArray().map(v=>+v.toFixed(1)) },
             camPos: cam.position.toArray().map(v=>+v.toFixed(2)), bottomRight: br.slice(0, 20),
             dom: { gas: R('#gas'), brake: R('#brake'), mission: R('#dhMission') } };
  }, 0.50 * 1600);
  await sleep(700);
  await p.screenshot({ path: '/tmp/photo/rig50.png' });
  console.log(JSON.stringify(res));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
