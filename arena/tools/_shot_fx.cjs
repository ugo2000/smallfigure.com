// 线上真实对战截图（AI 陪练），用来看新版 HUD / 舞台 / 命中特效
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
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: UA });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGE ERR', String(e).slice(0, 160)));
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.click('.tab[data-tab="register"]');
  await page.fill('#regEmail', `fx_${Date.now()}@test.com`);
  await page.fill('#regPass', 'testpass123');
  await page.click('#registerForm button[type="submit"]');
  await page.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.char-portrait img')].every(i => i.complete && i.naturalWidth > 0), { timeout: 25000 });
  await page.click('#charGrid .char-card:nth-child(3)');
  await page.click('#btnAI');
  await page.waitForSelector('#gameView.active', { timeout: 45000 });
  const game = page.locator('#game');
  await sleep(2200);
  await game.screenshot({ path: 'D:/WB/smallfigure.com/arena/tools/_live_1.png' });
  // 走近再连打
  await page.keyboard.down('KeyD'); await sleep(700); await page.keyboard.up('KeyD');
  for (let i = 0; i < 6; i++) { await page.keyboard.press('KeyK'); await sleep(220); }
  await game.screenshot({ path: 'D:/WB/smallfigure.com/arena/tools/_live_2.png' });
  for (let i = 0; i < 8; i++) { await page.keyboard.press('KeyI'); await sleep(180); }
  await game.screenshot({ path: 'D:/WB/smallfigure.com/arena/tools/_live_3.png' });
  console.log('shots saved');
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
