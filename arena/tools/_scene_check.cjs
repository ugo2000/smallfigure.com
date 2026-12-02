const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = 'http://127.0.0.1:8899';
const ROOT = 'D:/WB/smallfigure.com/arena';
function copy() { fs.copyFileSync(ROOT + '/tools/_rig_page.html', ROOT + '/public/_rig.html'); }
function drop() { try { fs.unlinkSync(ROOT + '/public/_rig.html'); } catch (e) {} }

const SHOTS = [
  ['重拳', [6, 10, 14, 20]],
  ['轻脚', [4, 8, 11, 15]],
  ['龙吟波', [16, 24, 30]],
  ['万佛朝宗', [20, 34, 44]]
];

(async () => {
  copy();
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  const errs = [];
  page.on('pageerror', e => errs.push('page:' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('con:' + m.text()); });
  await page.goto(BASE + '/_rig.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__r', { timeout: 30000 });
  await page.evaluate('window.__waitReady()');

  for (const [move, frames] of SHOTS) {
    for (const f of frames) {
      const url = await page.evaluate(`window.__scene(["longying","tiesha"], ${JSON.stringify(move)}, ${f})`);
      const name = move === '重拳' ? 'hp' : move === '轻脚' ? 'lk' : move === '龙吟波' ? 'sp' : 'sup';
      fs.writeFileSync(`${ROOT}/tools/_sc_${name}_${String(f).padStart(2, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
    }
    console.log('shot', move, frames.join(','));
  }
  if (errs.length) console.log('ERR', [...new Set(errs)].slice(0, 6));
  await browser.close();
  drop();
})().catch(e => { console.error('FATAL', e); drop(); process.exit(1); });
