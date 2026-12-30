const puppeteer = require('puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--window-size=800,360','--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 800, height: 360, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  const client = await p.target().createCDPSession();
  const frames = [];
  client.on('Page.screencastFrame', async (f) => {
    frames.push(f.data);
    try { await client.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (_) {}
  });
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 1 });
  const t0 = Date.now(); const marks = [];
  const rd = async (l) => { const s = await p.evaluate(() => Math.round((window.__STATS.speed||0)*3.6)); marks.push([l, s]); };
  await p.keyboard.down('ArrowUp');
  await sleep(6000); await rd('6s');
  await sleep(6000); await rd('12s');
  await sleep(6000); await rd('18s');
  await sleep(6000); await rd('24s');
  await p.keyboard.up('ArrowUp'); await p.keyboard.down('ArrowDown');
  await sleep(1500); await rd('brake1.5s');
  await sleep(1500); await rd('brake3.0s');
  await p.keyboard.up('ArrowDown'); await p.keyboard.down('ArrowUp');
  await sleep(1000); await rd('kick1.0s');
  await sleep(4000); await rd('kick5.0s');
  await sleep(3000); await rd('kick8.0s');
  await p.keyboard.up('ArrowUp');
  const secs = (Date.now() - t0) / 1000;
  await client.send('Page.stopScreencast');
  frames.forEach((d, i) => fs.writeFileSync('/tmp/vid/s' + String(i).padStart(4, '0') + '.jpg', Buffer.from(d, 'base64')));
  console.log(JSON.stringify({ frames: frames.length, seconds: +secs.toFixed(2), fps: +(frames.length / secs).toFixed(2), marks }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
