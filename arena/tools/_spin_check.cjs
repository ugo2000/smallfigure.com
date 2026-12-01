const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = 'http://127.0.0.1:8899';
const ROOT = 'D:/WB/smallfigure.com/arena';
function copy() { fs.copyFileSync(ROOT + '/tools/_fx_page.html', ROOT + '/public/_fx.html'); }
function drop() { try { fs.unlinkSync(ROOT + '/public/_fx.html'); } catch (e) {} }
(async () => {
  copy();
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(BASE + '/_fx.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 20000 });
  const r = await page.evaluate('window.__spin()');
  console.log('move=', r.info.move, 'state=', r.info.state, 'frames=', r.frames.length);
  r.frames.forEach((f, i) => fs.writeFileSync(ROOT + '/tools/_spin_' + i + '.png', Buffer.from(f.url.split(',')[1], 'base64')));
  if (errs.length) console.log('ERRORS', errs.slice(0, 5));
  await browser.close();
  drop();
})().catch(e => { console.error('FATAL', e); drop(); process.exit(1); });
