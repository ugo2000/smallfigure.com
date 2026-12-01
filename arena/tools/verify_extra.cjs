// UI regression: forgot-password entry, reset page, keybinding conflicts,
// self-join protection, room close. Run after the main 2-client verification.
const { chromium } = require('playwright-core');
const { execFileSync } = require('child_process');
const crypto = require('crypto');

const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const NODE = 'C:/Users/Administrator/.workbuddy/binaries/node/versions/22.22.2-6/node.exe';
const WRANGLER = 'C:/Users/Administrator/.workbuddy/binaries/node/workspace/node_modules/wrangler/bin/wrangler.js';
const results = [];
function ok(n, cond, extra) {
  results.push(!!cond);
  console.log((cond ? 'PASS ' : 'FAIL ') + n + (extra ? ' :: ' + String(extra).slice(0, 160) : ''));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897' },
    args: ['--disable-quic']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const email = 'ui_test_' + Date.now() + '@test.com';
  const newPass = 'brandnew123';

  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#authView.active');
    await page.click('.tab[data-tab="register"]');
    await page.fill('#regEmail', email);
    await page.fill('#regPass', 'oldpass123');
    await page.click('#registerForm button[type="submit"]');
    await page.waitForSelector('#lobbyView.active', { timeout: 20000 });

    // Forgot-password entry
    await page.click('#btnLogout');
    await page.waitForSelector('#authView.active');
    await page.click('#btnForgot');
    ok('Forgot password link opens form', await page.isVisible('#forgotForm'));
    await page.fill('#forgotEmail', email);
    await page.click('#forgotForm button[type="submit"]');
    await page.waitForSelector('#authMsg.ok', { timeout: 15000 });
    ok('Reset email request succeeds', (await page.textContent('#authMsg')).includes('reset link'));

    // Sign back in to obtain the session/user id for the remaining checks.
    await page.click('#btnForgotBack');
    await page.fill('#loginEmail', email);
    await page.fill('#loginPass', 'oldpass123');
    await page.click('#loginForm button[type="submit"]');
    await page.waitForSelector('#lobbyView.active', { timeout: 20000 });

    // Self-join + close room (through the same API the UI uses)
    const meRaw = await page.evaluate(async () => {
      const r = await fetch('/api/auth/me', { credentials: 'same-origin' });
      return { status: r.status, text: (await r.text()).slice(0, 200) };
    });
    const me = JSON.parse(meRaw.text);
    const post = (path, body) => page.evaluate(async ([p, b]) => {
      const r = await fetch(p, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      const text = await r.text();
      try { return JSON.parse(text); } catch (e) { return { ok: false, _status: r.status, _text: text.slice(0, 120) }; }
    }, [path, body]);
    const created = await post('/api/match/create', { id: me.user.id, name: 'tester', char: 'longying' });
    const selfJoin = await post('/api/match/join', { id: me.user.id, name: 'tester', char: 'tiesha', code: created.code });
    ok('Cannot join own room', selfJoin.ok === false && /own room/i.test(selfJoin.error || ''), JSON.stringify(selfJoin));
    await post('/api/match/close', { id: me.user.id, code: created.code });
    const afterClose = await post('/api/match/join', { id: me.user.id + 99999, name: 'other', char: 'tiesha', code: created.code });
    ok('Closed room code is invalid', afterClose.ok === false && /not found/i.test(afterClose.error || ''), JSON.stringify(afterClose));

    // Keybinding conflict: binding LEFT to D must move RIGHT to A
    await page.evaluate(() => (document.querySelector('#authView').classList.remove('active'), document.getElementById('lobbyView').classList.add('active')));
    await page.click('#btnKeys');
    await page.waitForSelector('#keysModal:not(.hidden)');
    await page.locator('.key-item button[data-k="LEFT"]').click();
    await page.keyboard.press('KeyD');
    await sleep(250);
    const left = await page.locator('.key-item button[data-k="LEFT"]').textContent();
    const right = await page.locator('.key-item button[data-k="RIGHT"]').textContent();
    ok('Key conflicts are swapped', left.trim() === 'D' && right.trim() === 'A', `LEFT=${left} RIGHT=${right}`);
    await page.click('#btnCloseKeys');

    // Full reset UI: seed a token (email link is not readable in this environment)
    const token = crypto.randomBytes(32).toString('hex');
    const thash = crypto.createHash('sha256').update(token).digest('hex');
    const expiry = Date.now() + 30 * 60 * 1000;
    execFileSync(NODE, [WRANGLER, 'd1', 'execute', 'smallfigure_downloads', '--remote', '--command',
      `INSERT INTO arena_password_resets (token_hash,user_id,expires_at) VALUES ('${thash}',${me.user.id},${expiry})`],
      { cwd: 'D:/WB/smallfigure.com/arena', stdio: 'pipe' });
    await page.goto(BASE + '/?reset=' + token, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#resetForm:not(.hidden)', { timeout: 10000 });
    ok('Reset link shows reset form', true);
    await page.fill('#resetPass', newPass);
    await page.fill('#resetPass2', newPass);
    await page.click('#resetForm button[type="submit"]');
    await page.waitForSelector('#lobbyView.active', { timeout: 20000 });
    ok('Reset signs user in automatically', true);
    await page.click('#btnLogout');
    await page.waitForSelector('#authView.active');
    await page.fill('#loginEmail', email);
    await page.fill('#loginPass', newPass);
    await page.click('#loginForm button[type="submit"]');
    await page.waitForSelector('#lobbyView.active', { timeout: 20000 });
    ok('Can sign in with new password', true);

  } catch (e) {
    ok('Flow completed without errors', false, String(e).slice(0, 300));
  } finally {
    await browser.close();
  }
  const pass = results.filter(Boolean).length;
  console.log(`\n===== ${pass}/${results.length} PASS =====`);
  process.exit(pass === results.length ? 0 : 1);
})();
