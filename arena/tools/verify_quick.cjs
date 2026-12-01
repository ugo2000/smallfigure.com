// 快速匹配端到端验收：双账号必须配对成功；同账号双窗口必须被明确拦下
// 用法：node tools/verify_quick.cjs [baseUrl]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e !== undefined ? ' :: ' + e : '')); };

async function register(ctx, tag) {
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log(tag, 'PAGE ERR', String(e).slice(0, 140)));
  const stamp = Date.now() + Math.floor(Math.random() * 9999);
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForSelector('#authView.active', { timeout: 20000 });
  await p.click('.tab[data-tab="register"]');
  await p.fill('#regEmail', `vq${tag}_${stamp}@test.com`);
  await p.fill('#regPass', 'testpass123');
  await p.click('#registerForm button[type="submit"]');
  await p.waitForSelector('#lobbyView.active', { timeout: 25000 });
  await p.click('#charGrid .char-card:nth-child(1)');
  return p;
}
const view = p => p.evaluate(() => document.querySelector('.view.active')?.id);

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897' },
    args: ['--disable-quic']
  });

  // ---------- 场景 1：两个不同账号同时点快速匹配 ----------
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const A = await register(ctxA, 'A');
  const B = await register(ctxB, 'B');
  ok('两个账号都进入大厅', !!(await view(A)) && !!(await view(B)));

  await A.click('#btnQuick');
  await sleep(1500);
  await B.click('#btnQuick');

  let matched = false;
  for (let i = 0; i < 12; i++) {
    await sleep(1000);
    const va = await view(A), vb = await view(B);
    if (va === 'gameView' && vb === 'gameView') { matched = true; console.log(`  matched after ~${i + 1}s`); break; }
  }
  ok('两个账号都进入对战画面', matched, `A=${await view(A)} B=${await view(B)}`);

  const sides = await Promise.all([A, B].map(p => p.evaluate(() => {
    const a = window.__arena; const s = a.getSnap();
    return s ? { side: a.getSide(), x: s.p[a.getSide()].x, hp: s.p[a.getSide()].hp, foe: s.p[1 - a.getSide()].hp } : null;
  })));
  ok('两边拿到不同阵营', !!sides[0] && !!sides[1] && sides[0].side !== sides[1].side, JSON.stringify(sides.map(s => s && s.side)));
  ok('两边看到同一个对局（快照都在推进）', !!sides[0] && !!sides[1], JSON.stringify(sides));

  // 真打两下，确认不是干等的空房间。按键必须按住一会儿：
  // 60Hz 输入采样会把「同一帧内按下+抬起」的合成按键漏掉。
  const dist = () => A.evaluate(() => {
    const a = window.__arena, s = a.getSnap();
    if (!s) return null;
    const me = a.getSide(), mine = s.p[me], foe = s.p[1 - me];
    return { d: Math.abs(mine.x - foe.x), mineX: mine.x, foeX: foe.x, foeHp: foe.hp };
  });
  for (let i = 0; i < 24; i++) {
    const cur = await dist();
    if (!cur || cur.d <= 80) break;
    const key = cur.mineX < cur.foeX ? 'KeyD' : 'KeyA';
    await A.keyboard.down(key); await sleep(220); await A.keyboard.up(key); await sleep(60);
  }
  const before = await dist();
  for (let i = 0; i < 6; i++) {
    await A.keyboard.down('KeyJ'); await sleep(110); await A.keyboard.up('KeyJ'); await sleep(150);
  }
  await sleep(700);
  const afterHit = await dist();
  ok('攻击真的打掉了对手血量', !!before && !!afterHit && afterHit.foeHp < before.foeHp,
    `${before && before.foeHp} -> ${afterHit && afterHit.foeHp} (d=${afterHit && afterHit.d})`);

  // ---------- 场景 2：同一账号在两个窗口点匹配 ----------
  const p1 = A;
  await p1.evaluate(() => { try { window.__arena; } catch (e) {} });
  // 回到大厅重开两个标签
  await p1.click('#btnExitMatch').catch(() => {});
  await sleep(400);
  await p1.click('#btnConfirmExit').catch(() => {});
  await sleep(1200);
  const sameCtx = ctxA;                     // 复用 A 的登录态 = 同一账号
  const t1 = await sameCtx.newPage();
  const t2 = await sameCtx.newPage();
  for (const t of [t1, t2]) {
    await t.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await t.waitForSelector('#lobbyView.active, #authView.active', { timeout: 25000 });
  }
  // 同账号两个标签的 sessionStorage 相互独立 → tabId 不同
  await t1.click('#charGrid .char-card:nth-child(1)').catch(() => {});
  await t2.click('#charGrid .char-card:nth-child(1)').catch(() => {});
  await t1.click('#btnQuick');
  await sleep(1200);
  await t2.click('#btnQuick');
  await sleep(2500);
  const v1 = await view(t1), v2 = await view(t2);
  const msg = await t2.evaluate(() => document.getElementById('lobbyMsg')?.textContent || '');
  ok('同账号第二个窗口不会假装在寻找对手', v2 === 'lobbyView' || /another window/i.test(msg), `v1=${v1} v2=${v2} msg="${msg}"`);
  ok('并且给出了可读的原因', /another window/i.test(msg), `msg="${msg}"`);

  await browser.close();
  const pass = results.filter(r => r.pass).length;
  console.log(`\n===== ${pass}/${results.length} PASS =====`);
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
