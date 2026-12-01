// 出招帧诊断：按键后采样引擎状态与动画帧
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const A = await ctx.newPage();
  A.on('pageerror', e => console.log('PAGE ERR', String(e).slice(0, 200)));
  await A.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await A.waitForSelector('#authView.active');
  await A.click('.tab[data-tab="register"]');
  await A.fill('#regEmail', `dg_${Date.now()}@test.com`);
  await A.fill('#regPass', 'testpass123');
  await A.click('#registerForm button[type="submit"]');
  await A.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await A.waitForFunction(() => [...document.querySelectorAll('.char-portrait img')].every(i => i.complete && i.naturalWidth > 0), { timeout: 25000 });
  await A.click('#btnQuick');
  await A.waitForSelector('#gameView.active', { timeout: 45000 });
  await sleep(2500);

  console.log('activeElement', await A.evaluate(() => document.activeElement && document.activeElement.tagName + '#' + document.activeElement.id));
  await A.click('#game', { position: { x: 500, y: 300 } });
  console.log('after click', await A.evaluate(() => document.activeElement && document.activeElement.tagName + '#' + document.activeElement.id));

  for (const key of ['KeyJ', 'KeyK', 'KeyI', 'KeyU', 'KeyL']) {
    await A.keyboard.down(key);
    await sleep(30);
    await A.keyboard.up(key);
    const s1 = await A.evaluate(() => { const s = window.__snap; return s ? { st: s.p[0].state, mf: s.p[0].mf, mv: s.p[0].move, d: Math.abs(s.p[0].x - s.p[1].x) } : null; });
    await sleep(120);
    const s2 = await A.evaluate(() => { const s = window.__snap; return s ? { st: s.p[0].state, mf: s.p[0].mf, mv: s.p[0].move } : null; });
    console.log(key, 'after30ms', JSON.stringify(s1), 'after150ms', JSON.stringify(s2));
    await sleep(500);
  }
  await browser.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
