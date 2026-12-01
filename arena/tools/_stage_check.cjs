// 场景目检：六座主场各抓一张，再让几个不同组合站上去看对手印记是否起作用。
// 跑完自己删临时页与 PNG，不留垃圾。
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = 'http://127.0.0.1:8899';
const ROOT = 'D:/WB/smallfigure.com/arena';
const OUT = path.join(ROOT, 'outputs');

(async () => {
  fs.copyFileSync(ROOT + '/tools/_stage_page.html', ROOT + '/public/_stage.html');
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-proxy-server', '--disable-quic'] });
  const page = await browser.newPage({ viewport: { width: 1040, height: 580 } });
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(BASE + '/_stage.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 20000 });

  const names = ['temple', 'forge', 'snow', 'tavern', 'desert', 'night'];
  const chars = ['longying', 'tiesha', 'baihe', 'zuixian', 'xiewei', 'shiseng'];

  // 1) 六座场，各配自己的主人的对手印记
  for (let i = 0; i < 6; i++) {
    const url = await page.evaluate(([s, rv]) => window.__bg(s, rv), [i, chars[(i + 3) % 6]]);
    if (!url) { console.log('FAIL bg', names[i]); continue; }
    fs.writeFileSync(path.join(OUT, 'stage_' + i + '_' + names[i] + '.png'), Buffer.from(url.split(',')[1], 'base64'));
    console.log('ok bg', i, names[i]);
  }

  // 2) 同一座场 + 不同对手 = 不同画面（对手印记）
  for (const rv of ['tiesha', 'baihe', 'xiewei', 'shiseng']) {
    const url = await page.evaluate(([s, r2]) => window.__bg(s, r2), [0, rv]);
    if (url) fs.writeFileSync(path.join(OUT, 'rival0_' + rv + '.png'), Buffer.from(url.split(',')[1], 'base64'));
  }

  // 3) 真实对局：三对组合，检查选场是否按角色走、人物在场上是否清楚
  const pairs = [['longying', 'tiesha'], ['baihe', 'xiewei'], ['zuixian', 'shiseng']];
  for (const [a, b] of pairs) {
    const res = await page.evaluate(([x, y, rd]) => window.__scene(x, y, rd), [a, b, 0]);
    if (!res) { console.log('FAIL scene', a, b); continue; }
    fs.writeFileSync(path.join(OUT, 'scene_' + a + '_' + b + '.png'), Buffer.from(res.url.split(',')[1], 'base64'));
    console.log('ok scene', a, 'vs', b, '-> stage', res.stage, names[res.stage]);
  }

  const pageErrs = await page.evaluate(() => window.__errs || []);
  if (errs.length) console.log('ERRORS', errs.slice(0, 6));
  if (pageErrs.length) console.log('PAGE ERRORS', pageErrs.slice(0, 6));
  await browser.close();
  try { fs.unlinkSync(ROOT + '/public/_stage.html'); } catch (e) {}
  console.log('done');
})();
