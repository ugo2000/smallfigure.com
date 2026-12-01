// 截取实战出招序列 + 帧率采样
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = 'D:/WB/smallfigure.com/arena/outputs/';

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
  await A.fill('#regEmail', `fr_${Date.now()}@test.com`);
  await A.fill('#regPass', 'testpass123');
  await A.click('#registerForm button[type="submit"]');
  await A.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await A.waitForFunction(() => [...document.querySelectorAll('.char-portrait img')].every(i => i.complete && i.naturalWidth > 0), { timeout: 25000 });
  await A.click('#charGrid .char-card:nth-child(5)');   // 蝎尾（腿法）
  await A.click('#btnQuick');
  await A.waitForSelector('#gameView.active', { timeout: 45000 });
  await sleep(2600);

  // 帧率：连续 2.5 秒
  const fps = await A.evaluate(() => new Promise(res => {
    let n = 0; const t0 = performance.now();
    function tick() { n++; if (performance.now() - t0 < 2500) requestAnimationFrame(tick); else res(Math.round(n / ((performance.now() - t0) / 1000))); }
    requestAnimationFrame(tick);
  }));
  console.log('FPS idle', fps);

  // 重脚连拍
  const shots = [];
  await A.keyboard.press('KeyI');
  for (let i = 0; i < 8; i++) {
    const p = out + `seq_${i}.png`;
    await A.locator('#gameWrap').screenshot({ path: p });
    shots.push(p);
    await sleep(45);
  }
  await sleep(1200);
  // 必杀连拍
  await A.keyboard.press('KeyL');
  for (let i = 0; i < 6; i++) {
    await A.locator('#gameWrap').screenshot({ path: out + `seqb_${i}.png` });
    await sleep(60);
  }
  await sleep(600);
  await A.screenshot({ path: out + 'arena_battle_v4.png' });

  const fps2 = await A.evaluate(() => new Promise(res => {
    let n = 0; const t0 = performance.now();
    function tick() { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(Math.round(n / ((performance.now() - t0) / 1000))); }
    requestAnimationFrame(tick);
  }));
  console.log('FPS after attacks', fps2);
  console.log('shots', shots.length);
  await browser.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
