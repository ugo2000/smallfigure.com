// 大厅视觉验收截图：注册一个新账号 → 停在选人 + 四种模式卡片
// 用法：node tools/shot_lobby.cjs [baseUrl] [outPath]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const OUT = process.argv[3] || 'outputs/arena_lobby_v4.png';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897' },
    args: ['--disable-quic']
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  A.on('pageerror', e => console.log('PAGE ERR', String(e).slice(0, 160)));
  const stamp = Date.now();
  await A.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await A.waitForSelector('#authView.active', { timeout: 20000 });
  await A.click('.tab[data-tab="register"]');
  await A.fill('#regEmail', `lobby_${stamp}@test.com`);
  await A.fill('#regPass', 'testpass123');
  await A.click('#registerForm button[type="submit"]');
  await A.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await A.waitForFunction(() => [...document.querySelectorAll('.char-portrait img')].every(i => i.complete && i.naturalWidth > 0), { timeout: 25000 });
  await A.click('#charGrid .char-card:nth-child(1)');
  await sleep(900);
  await A.screenshot({ path: OUT, fullPage: false });
  const cards = await A.evaluate(() => [...document.querySelectorAll('.mode-card')].map(c => ({
    id: c.id || 'join', h: Math.round(c.getBoundingClientRect().height), w: Math.round(c.getBoundingClientRect().width)
  })));
  const overflow = await A.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  console.log('saved', OUT, JSON.stringify(cards), 'hOverflow=' + overflow);
  await browser.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
