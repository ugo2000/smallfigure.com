// 直接用 canvas 读回逐帧，避开截图延迟，抓真实出招帧
const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const MOVE = process.argv[3] || 'KeyI';
const TAG = process.argv[4] || 'kick';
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
  await A.fill('#regEmail', `cf_${Date.now()}@test.com`);
  await A.fill('#regPass', 'testpass123');
  await A.click('#registerForm button[type="submit"]');
  await A.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await A.waitForFunction(() => [...document.querySelectorAll('.char-portrait img')].every(i => i.complete && i.naturalWidth > 0), { timeout: 25000 });
  await A.click('#btnQuick');
  await A.waitForSelector('#gameView.active', { timeout: 45000 });
  await sleep(2500);

  // 把采样函数装进页面：按固定节奏读 canvas，同时记录引擎状态
  await A.evaluate(() => {
    window.__grab = (ms, gap) => new Promise(res => {
      const c = document.getElementById('game');
      const out = [];
      const t0 = performance.now();
      function step() {
        const s = window.__snap;
        out.push({
          img: c.toDataURL('image/png'),
          st: s ? s.p[0].state : '?',
          mf: s ? s.p[0].mf : -1,
          mv: s ? s.p[0].move : null,
          hp: s ? s.p.map(p => p.hp) : null
        });
        if (performance.now() - t0 < ms) setTimeout(step, gap);
        else res(out);
      }
      step();
    });
  });

  await A.keyboard.down('KeyA');
  await sleep(520);
  await A.keyboard.up('KeyA');
  await sleep(180);
  await A.keyboard.down(MOVE);
  await sleep(40);
  await A.keyboard.up(MOVE);
  const frames = await A.evaluate(([ms, gap]) => window.__grab(ms, gap), [640, 55]);
  frames.forEach((f, i) => {
    fs.writeFileSync(out + `raw_${TAG}_${i}.png`, Buffer.from(f.img.split(',')[1], 'base64'));
  });
  console.log(frames.map(f => `${i2(f.st)}+${f.mf}${f.mv ? ':' + f.mv : ''}`).join(' | '));
  function i2(s) { return s; }
  await browser.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
