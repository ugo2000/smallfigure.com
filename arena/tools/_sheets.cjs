const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = 'http://127.0.0.1:8899';
const ROOT = 'D:/WB/smallfigure.com/arena';
function copy() { fs.copyFileSync(ROOT + '/tools/_rig_page.html', ROOT + '/public/_rig.html'); }
function drop() { try { fs.unlinkSync(ROOT + '/public/_rig.html'); } catch (e) {} }
const CHARS = (process.argv[2] || 'longying,tiesha,baihe,zuixian,xiewei,shiseng').split(',');

(async () => {
  copy();
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  await page.goto(BASE + '/_rig.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__r', { timeout: 30000 });
  await page.evaluate('window.__waitReady()');
  for (const ch of CHARS) {
    const lab = await page.evaluate(`window.__labelSheet(${JSON.stringify(ch)})`);
    if (lab) fs.writeFileSync(`${ROOT}/tools/_lab_${ch}.png`, Buffer.from(lab.split(',')[1], 'base64'));
    const pl = await page.evaluate(`window.__plateSheet(${JSON.stringify(ch)})`);
    if (pl) fs.writeFileSync(`${ROOT}/tools/_plate_${ch}.png`, Buffer.from(pl.split(',')[1], 'base64'));
    console.log('sheet written', ch);
  }
  await browser.close();
  drop();
})().catch(e => { console.error('FATAL', e); drop(); process.exit(1); });
