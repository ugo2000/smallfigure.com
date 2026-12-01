const { chromium } = require('playwright-core');
(async () => {
  const br = await chromium.launch({
    executablePath: 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe',
    headless: true, args: ['--no-proxy-server', '--disable-quic']
  });
  const p = await br.newPage();
  p.on('pageerror', e => console.log('EX', String(e).slice(0, 300)));
  await p.goto('http://127.0.0.1:8781/dev-rig.html?char=longying&anims=idle', { waitUntil: 'networkidle' });
  await p.waitForFunction('window.__ready === true');
  const r = await p.evaluate(() => {
    const cv = document.createElement('canvas');
    const out = {};
    const pairs = [['idle', 0], ['hp', 0], ['hp', 8], ['hp', 14], ['lk', 8], ['hk', 13]];
    for (const pair of pairs) {
      const c = window.__rig.frame(pair[0], pair[1]);
      cv.width = c.width; cv.height = c.height;
      const g = cv.getContext('2d');
      g.clearRect(0, 0, cv.width, cv.height);
      g.drawImage(c, 0, 0);
      const d = g.getImageData(0, 0, cv.width, cv.height).data;
      let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
      for (let y = 0; y < cv.height; y++) {
        for (let x = 0; x < cv.width; x++) {
          if (d[(y * cv.width + x) * 4 + 3] > 20) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      out[pair[0] + '#' + pair[1]] = { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0 };
    }
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  await br.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
