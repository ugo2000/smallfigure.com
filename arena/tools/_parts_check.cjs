const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = 'http://127.0.0.1:8899';
const ROOT = 'D:/WB/smallfigure.com/arena';
function copy() { fs.copyFileSync(ROOT + '/tools/_rig_page.html', ROOT + '/public/_rig.html'); }
function drop() { try { fs.unlinkSync(ROOT + '/public/_rig.html'); } catch (e) {} }

const CHARS = (process.argv[2] || 'longying,tiesha,baihe,zuixian,xiewei,shiseng').split(',');
const SHOW = process.argv[3] !== 'noshot';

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

  for (const ch of CHARS) {
    const c = await page.evaluate(`window.__claim(${JSON.stringify(ch)})`);
    const rc = await page.evaluate(`window.__recon(${JSON.stringify(ch)})`);
    const am = await page.evaluate(`window.__amp2(${JSON.stringify(ch)})`);
    console.log(`=== ${ch} claim=${c && c.claim} has=${c && c.has} recon=${rc && rc.mean} big=${rc && rc.bigPct}%`);
    if (am) {
      for (const k of ['hp', 'lk', 'hk', 'dp', 'sp', 'sup']) {
        if (!am[k]) continue;
        const v = am[k];
        console.log('   ' + k.padEnd(4) + Object.entries(v).map(([a, b]) => `${a}:${b}`).join(' '));
      }
    }
  }

  if (SHOW) {
    const sheet = await page.evaluate(`window.__partsSheet(${JSON.stringify(CHARS[0])})`);
    if (sheet) fs.writeFileSync(`${ROOT}/tools/_parts_sheet.png`, Buffer.from(sheet.split(',')[1], 'base64'));
    const shots = await page.evaluate(`window.__shots(${JSON.stringify(CHARS[0])}, 'hp', [0,6,10,14,20])`);
    if (shots) shots.forEach(s => fs.writeFileSync(`${ROOT}/tools/_rig_hp_${String(s.f).padStart(2,'0')}.png`, Buffer.from(s.url.split(',')[1], 'base64')));
    const shots2 = await page.evaluate(`window.__shots(${JSON.stringify(CHARS[0])}, 'lk', [0,4,8,11])`);
    if (shots2) shots2.forEach(s => fs.writeFileSync(`${ROOT}/tools/_rig_lk_${String(s.f).padStart(2,'0')}.png`, Buffer.from(s.url.split(',')[1], 'base64')));
    const shots3 = await page.evaluate(`window.__shots(${JSON.stringify(CHARS[0])}, 'dp', [0,6,12,22])`);
    if (shots3) shots3.forEach(s => fs.writeFileSync(`${ROOT}/tools/_rig_dp_${String(s.f).padStart(2,'0')}.png`, Buffer.from(s.url.split(',')[1], 'base64')));
    console.log('shots written');
  }
  if (errs.length) console.log('ERR', [...new Set(errs)].slice(0, 5));
  await browser.close();
  drop();
})().catch(e => { console.error('FATAL', e); drop(); process.exit(1); });
