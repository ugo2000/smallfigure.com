const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = 'http://127.0.0.1:8899';
const ROOT = 'D:/WB/smallfigure.com/arena';
fs.copyFileSync(ROOT + '/tools/_rig_page.html', ROOT + '/public/_rig.html');
(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  const errs = [];
  page.on('pageerror', e => errs.push('page:' + e.message));
  await page.goto(BASE + '/_rig.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__r', { timeout: 30000 });
  await page.evaluate('window.__waitReady()');
  const chars = (process.argv[2] || 'longying,tiesha,baihe,zuixian,xiewei,shiseng').split(',');
  for (const ch of chars) {
    const sh = await page.evaluate(`window.__gridSheet(${JSON.stringify(ch)})`);
    if (sh) fs.writeFileSync(ROOT + '/tools/_grid_' + ch + '.png', Buffer.from(sh.split(',')[1], 'base64'));
    console.log('grid', ch);
  }
  console.log('errs', errs);
  await browser.close();
  fs.unlinkSync(ROOT + '/public/_rig.html');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
