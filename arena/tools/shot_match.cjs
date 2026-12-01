// 匹配界面截图：注册 → 选人 → Quick Match → 截取倒计时与「Practice vs AI」入口
// 用法：node tools/shot_match.cjs [baseUrl] [outPath]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const OUT = process.argv[3] || 'outputs/arena_match_wait.png';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897' },
    args: ['--disable-quic']
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const A = await ctx.newPage();
  A.on('pageerror', e => console.log('PAGE ERR', String(e).slice(0, 160)));
  const stamp = Date.now();
  await A.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await A.waitForSelector('#authView.active', { timeout: 20000 });
  await A.click('.tab[data-tab="register"]');
  await A.fill('#regEmail', `shotm_${stamp}@test.com`);
  await A.fill('#regPass', 'testpass123');
  await A.click('#registerForm button[type="submit"]');
  await A.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await A.click('#charGrid .char-card:nth-child(1)');
  await A.click('#btnQuick');
  await A.waitForSelector('#matchView.active', { timeout: 10000 });
  await sleep(1200);
  await A.screenshot({ path: OUT, fullPage: false });
  console.log('saved', OUT);
  await A.click('#btnCancel').catch(() => {});
  await browser.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
