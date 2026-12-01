const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'http://127.0.0.1:8899';
const ROOT = 'D:/WB/smallfigure.com/arena';
const HARNESS = '_fx';
function copyHarness() { require('fs').copyFileSync(ROOT + '/tools/_fx_page.html', ROOT + '/public/_fx.html'); }
function dropHarness() { try { require('fs').unlinkSync(ROOT + '/public/_fx.html'); } catch (e) {} }
const OUT = 'D:/WB/smallfigure.com/arena/tools/';

(async () => {
  copyHarness();
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--no-proxy-server', '--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  const errs = [];
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  await page.goto(BASE + '/_fx.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 20000 });

  const res = await page.evaluate('window.__scenario()');
  res.frames.forEach((name, i) => {
    const b64 = res.urls[i].split(',')[1];
    fs.writeFileSync(OUT + '_fx_' + name + '.png', Buffer.from(b64, 'base64'));
  });
  console.log('frames:', res.frames.join(', '));
  console.log('portraits:', res.portraits.join(','));
  console.log('hp:', res.hp.join('/'));
  if (res.errors.length) console.log('RUNTIME ERRORS:', res.errors.slice(0, 6));
  if (errs.length) console.log('CONSOLE:', errs.slice(0, 6));

  const bench = await page.evaluate('window.__bench(240)');
  console.log('bench(240 frames, dpr=1):', JSON.stringify(bench));

  for (const st of [1, 2]) {
    const shot = await page.evaluate('window.__stageShot(' + st + ')');
    fs.writeFileSync(OUT + '_fx_stage' + st + '.png', Buffer.from(shot.urls[0].split(',')[1], 'base64'));
  }
  await browser.close();
  dropHarness();
})().catch(e => { console.error('FATAL', e); dropHarness(); process.exit(1); });
