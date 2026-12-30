const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--allow-file-access-from-files', '--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1280, height: 640, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  await p.click('#dhCam'); await sleep(900); await p.click('#dhCam'); await sleep(1800);
  const r = await p.evaluate(() => {
    const root = window.__CAB_ROOT;
    const out = { named: [], dashChildrenOfNamed: [], scaleOfDash: null, dashParentChain: [] };
    const chain = (o) => { const a = []; let n = o; while (n && n !== root.parent) { a.push((n.name || '?') + (n.scale && Math.abs(n.scale.x - 1) > 0.001 ? ' s=' + n.scale.x.toFixed(3) : '')); n = n.parent; } return a; };
    root.traverse((o) => {
      if (o.name === 'SteeringWheel') {
        const kids = o.children.map((c) => c.name + (Math.abs(c.scale.x - 1) > 0.001 ? ' s=' + c.scale.x.toFixed(3) : ''));
        out.named.push({ chain: chain(o), scale: +o.scale.x.toFixed(3), pos: o.position.toArray().map((v) => +v.toFixed(2)), kids });
      }
    });
    const dash = root.getObjectByName('Object_17');
    if (dash) { out.dashParentChain = chain(dash); out.scaleOfDash = +dash.scale.x.toFixed(3); }
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
