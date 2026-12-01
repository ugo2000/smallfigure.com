// 双人快速匹配深度诊断：记录 WebSocket 生命周期 + 前端视图/文案状态
// 用法：node tools/diag_quick.cjs [baseUrl]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const HOOK = `
  window.__wslog = [];
  const OrigWS = window.WebSocket;
  function PatchedWS(url, proto) {
    const ws = proto === undefined ? new OrigWS(url) : new OrigWS(url, proto);
    const tag = String(url).replace(/^wss?:\\/\\/[^/]+/, '');
    window.__wslog.push('create ' + tag);
    ws.addEventListener('open', () => window.__wslog.push('open ' + tag));
    ws.addEventListener('close', e => window.__wslog.push('close ' + tag + ' code=' + e.code + ' reason=' + e.reason));
    ws.addEventListener('error', () => window.__wslog.push('error ' + tag));
    ws.addEventListener('message', e => {
      let t = '?';
      try { t = JSON.parse(e.data).t; } catch (err) {}
      window.__wslog.push('msg ' + t);
    });
    return ws;
  }
  PatchedWS.prototype = OrigWS.prototype;
  PatchedWS.CONNECTING = 0; PatchedWS.OPEN = 1; PatchedWS.CLOSING = 2; PatchedWS.CLOSED = 3;
  window.WebSocket = PatchedWS;
`;

async function mk(browser, tag) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(HOOK);
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log(tag, 'PAGE ERR', String(e).slice(0, 160)));
  p.on('console', m => { if (m.type() === 'error') console.log(tag, 'CONSOLE', m.text().slice(0, 160)); });
  p.on('response', async r => {
    if (!r.url().includes('/api/match/')) return;
    let body = '';
    try { body = (await r.text()).slice(0, 160); } catch (e) { body = '(body unreadable)'; }
    console.log(tag, '<<', r.request().method(), r.url().split('/api/match/')[1], r.status(), '=>', body);
  });
  const stamp = Date.now() + Math.floor(Math.random() * 999);
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForSelector('#authView.active', { timeout: 20000 });
  await p.click('.tab[data-tab="register"]');
  await p.fill('#regEmail', `q${tag}_${stamp}@test.com`);
  await p.fill('#regPass', 'testpass123');
  await p.click('#registerForm button[type="submit"]');
  await p.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await p.click('#charGrid .char-card:nth-child(1)');
  return p;
}

const state = p => p.evaluate(() => ({
  view: document.querySelector('.view.active')?.id,
  sub: document.getElementById('matchSub')?.textContent,
  title: document.getElementById('matchTitle')?.textContent,
  running: window.__arena ? window.__arena.getRunning() : null,
  ws: window.__wslog ? window.__wslog.slice(-6) : null
}));

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897' },
    args: ['--disable-quic']
  });
  const A = await mk(browser, 'A');
  const B = await mk(browser, 'B');
  console.log('--- A quick match ---');
  await A.click('#btnQuick');
  await sleep(2200);
  console.log('A:', JSON.stringify(await state(A)));
  console.log('--- B quick match ---');
  await B.click('#btnQuick');
  for (let i = 0; i < 6; i++) {
    await sleep(1000);
    console.log(`t+${i + 1}s`, 'A', JSON.stringify(await state(A)));
    console.log(`t+${i + 1}s`, 'B', JSON.stringify(await state(B)));
  }
  await browser.close();
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
