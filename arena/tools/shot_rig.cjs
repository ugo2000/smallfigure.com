const { chromium } = require('playwright-core');
const url = process.argv[2] || 'http://127.0.0.1:8781/dev-rig.html';
const out = process.argv[3] || 'outputs/rig_longying.png';
(async () => {
  const br = await chromium.launch({
    executablePath: 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe',
    headless: true, args: ['--no-proxy-server', '--disable-quic']
  });
  const p = await br.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1 });
  p.on('console', m => { if (m.type() === 'error') console.log('PAGE ERR', m.text().slice(0, 200)); });
  p.on('pageerror', e => console.log('PAGE EX', String(e).slice(0, 200)));
  await p.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await p.waitForFunction('window.__ready === true', null, { timeout: 30000 });
  await p.screenshot({ path: out, fullPage: true });
  console.log('saved', out);
  await br.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
