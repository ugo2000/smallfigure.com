// 五个新组合技的线上端到端验收（房号双人局 + B 当木桩）
// 用法：NODE_PATH=... node tools/verify_newmoves.cjs [base]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e !== undefined ? ' :: ' + String(e).slice(0, 200) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function register(p, mail) {
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForSelector('#authView.active', { timeout: 20000 });
  for (let i = 0; i < 3; i++) {
    try {
      if (await p.locator('#lobbyView.active').count()) return;
      await p.click('.tab[data-tab="register"]');
      await p.fill('#regEmail', mail.replace('@', `_${i}@`));
      await p.fill('#regPass', 'testpass123');
      await p.click('#registerForm button[type="submit"]');
      await p.waitForSelector('#lobbyView.active', { timeout: 12000 });
      return;
    } catch (e) { await sleep(1200); }
  }
  throw new Error('注册失败');
}
const snapOf = p => p.evaluate(() => {
  const a = window.__arena, s = a.getSnap();
  if (!s) return null;
  const side = a.getSide(), me = s.p[side], foe = s.p[1 - side];
  return {
    f: s.f, ph: s.phase, run: a.getRunning(), state: me.state, move: me.move || null,
    hp: me.hp, meter: me.meter, x: me.x, facing: me.facing,
    foeHp: foe.hp, dx: Math.abs(foe.x - me.x)
  };
});
async function waitLive(p, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snapOf(p);
    if (s && s.run && s.ph === 'fight') return s;
    await sleep(120);
  }
  return null;
}
async function waitFree(p, ms = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snapOf(p);
    if (s && ['idle', 'walk', 'guard'].includes(s.state)) return s;
    await sleep(50);
  }
  return await snapOf(p);
}
async function closeIn(A, FWD, near, ms = 1800) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snapOf(A);
    if (!s || s.dx <= near) return;
    await A.keyboard.down(FWD); await sleep(120); await A.keyboard.up(FWD); await sleep(30);
  }
}
async function tap(A, key, hold = 80) {
  await A.keyboard.down(key); await sleep(hold); await A.keyboard.up(key);
}
// 两键刻意错开 35ms：真人不可能同帧按下，必须靠起手取消窗口成立
async function tapCombo(A, k1, k2, hold = 90) {
  await A.keyboard.down(k1); await sleep(35);
  await A.keyboard.down(k2); await sleep(hold);
  await A.keyboard.up(k2); await A.keyboard.up(k1);
}
async function watchMove(A, name, ms = 1600) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snapOf(A);
    if (s && s.move === name) return s;
    await sleep(45);
  }
  return null;
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const A = await ctxA.newPage(), B = await ctxB.newPage();
  const errs = [];
  for (const p of [A, B]) p.on('pageerror', e => errs.push(String(e)));
  const stamp = Date.now();
  try {
    await register(A, `nma_${stamp}@test.com`);
    await register(B, `nmb_${stamp}@test.com`);

    await A.click('#btnMovesLobby');
    await A.waitForSelector('#movesModal:not(.hidden)', { timeout: 8000 });
    const moveText = await A.locator('#moveList').innerText();
    const rows = await A.locator('#moveList .move-row').count();
    ok('出招表列出 11 条指令', rows >= 11, 'rows=' + rows);
    ok('出招表含五个新招', ['光波刃', '倒立风车', '旋身升龙', '影袭', '风火轮'].every(n => moveText.includes(n)), moveText.replace(/\n/g, ' ').slice(0, 140));
    await A.click('#btnCloseMoves'); await sleep(250);

    await A.locator('.char-card').nth(0).click();
    await B.locator('.char-card').nth(1).click();
    await A.click('#btnCreate');
    await A.waitForSelector('#matchCode:not(.hidden)', { timeout: 15000 });
    const code = (await A.locator('#matchCode').innerText()).trim().split('\n')[0].trim();
    await B.fill('#roomCode', code);
    await B.click('#btnJoin');
    await A.waitForSelector('#gameView.active', { timeout: 25000 });
    await B.waitForSelector('#gameView.active', { timeout: 25000 });
    const st0 = await waitLive(A);
    ok('进入实时对战', !!st0, JSON.stringify(st0));
    if (!st0) throw new Error('对局未进入 fight');
    // 影袭会把人瞬移到对手背后并翻转朝向，前进键必须每次现读，
    // 用开局固定的 FWD 会越走越远，后面所有测试都打空。
    const curFwd = async () => ((await snapOf(A)).facing === 1 ? 'KeyD' : 'KeyA');

    // 攒气：重拳打木桩
    async function earn(min) {
      // 重拳整套 28 帧（约 470ms），必须等收招再打下一拳，否则一半输入浪费在硬直里。
      const t0 = Date.now();
      while (Date.now() - t0 < 30000) {
        const s = await snapOf(A);
        if (!s || s.meter >= min) return;
        if (s.dx > 74) await closeIn(A, await curFwd(), 56, 900);
        await waitFree(A, 4000);
        await tap(A, 'KeyK', 80);
        await sleep(470);
      }
    }
    async function combo(name, k1, k2, min) {
      // 代理往返抖动会让两键间隔偶尔超出起手窗口，给一次重试。
      // 招式本身是否成立由纯逻辑测试 17/17 覆盖，这里验的是线上端到端可达性。
      for (let attempt = 0; attempt < 2; attempt++) {
        await earn(min);
        await waitFree(A);
        const before = await snapOf(A);
        const watcher = watchMove(A, name, 1600);
        await tapCombo(A, k1, k2);
        const got = await watcher;
        if (got) {
          ok(`组合键出「${name}」`, true, 'move=' + got.move + ' meter=' + (before && before.meter));
          await sleep(900);
          return;
        }
        if (attempt === 0) await sleep(600);
      }
      const last = await snapOf(A);
      ok(`组合键出「${name}」`, false, 'move=' + (last && last.move) + ' meter=' + (last && last.meter));
    }

    await combo('倒立风车', 'KeyU', 'KeyI', 0);
    await combo('光波刃', 'KeyJ', 'KeyK', 30);
    await combo('旋身升龙', 'KeyJ', 'KeyI', 30);
    await combo('影袭', 'KeyK', 'KeyU', 20);

    // 搓 →↓→ + K
    await earn(50); await waitFree(A);
    const wm = await snapOf(A);
    ok('风火轮前气力充足', !!wm && wm.meter >= 50, 'meter=' + (wm && wm.meter));
    const WFWD = await curFwd();
    await tap(A, WFWD, 90);
    await tap(A, 'KeyS', 90);   // 下是相对朝向的，两边都按 S
    await A.keyboard.down(WFWD); await sleep(40);
    await A.keyboard.down('KeyU'); await sleep(100);
    await A.keyboard.up('KeyU'); await A.keyboard.up(WFWD);
    const wheel = await watchMove(A, '风火轮');
    ok('搓 →↓→+K 出「风火轮」', !!wheel, 'move=' + ((wheel && wheel.move) || (await snapOf(A)).move));

    ok('全程无脚本异常', errs.length === 0, errs.slice(0, 3).join(' | '));
  } catch (e) {
    ok('验收流程未抛异常', false, e.message);
  }
  console.log(`\n===== ${results.filter(r => r.pass).length}/${results.length} PASS =====`);
  if (results.some(r => !r.pass)) process.exitCode = 1;
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
