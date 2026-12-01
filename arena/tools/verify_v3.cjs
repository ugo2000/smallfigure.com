// 指令输入 / 按键组合 / 旋风腿 / 人声 / 服务端循环 的线上端到端验收
// 用「房号双人局 + B 当木桩」而不是人机房：人机对打时验收脚本的反应延迟（代理往返 ~100ms）
// 会让每个用例都撞在受身硬直上，时机根本不可控；木桩局才能量到干净的伤害数字。
// 用法：NODE_PATH=... node tools/verify_v3.cjs [base]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e ? ' :: ' + String(e).slice(0, 240) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const newCtx = b => b.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });

async function register(A, mail, pw) {
  await A.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await A.waitForSelector('#authView.active', { timeout: 20000 });
  for (let i = 0; i < 3; i++) {
    try {
      if (await A.locator('#lobbyView.active').count()) return;
      await A.click('.tab[data-tab="register"]');
      await A.fill('#regEmail', mail.replace('@', `_${i}@`));
      await A.fill('#regPass', pw);
      await A.click('#registerForm button[type="submit"]');
      await A.waitForSelector('#lobbyView.active', { timeout: 12000 });
      return;
    } catch (e) {
      console.log('注册重试 ' + (i + 1) + '/3');
      await sleep(1200);
    }
  }
  throw new Error('注册后没进大厅');
}

// 一次取全：自己 + 对手（木桩） + 服务端帧号
const snapOf = p => p.evaluate(() => {
  const a = window.__arena, s = a.getSnap();
  if (!s) return null;
  const side = a.getSide();
  const me = s.p[side], foe = s.p[1 - side];
  return {
    f: s.f, ph: s.phase, run: a.getRunning(),
    // 线上快照里 move 就是招名字符串（客户端 applySnapshot 才包成 {name}）
    state: me.state, move: me.move || null,
    hp: me.hp, meter: me.meter, x: me.x, facing: me.facing,
    foeHp: foe.hp, foeX: foe.x, foeState: foe.state,
    dx: Math.abs(foe.x - me.x)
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

async function closeIn(A, FWD, near, ms = 2000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snapOf(A);
    if (!s || s.dx <= near) return s;
    await A.keyboard.down(FWD);
    await sleep(120);
    await A.keyboard.up(FWD);
    await sleep(30);
  }
  return await snapOf(A);
}

// tap 而不是 press：press 的 down+up 可能压在同一帧，客户端掩码里根本没有这个键
async function tap(A, key, hold = 80) {
  await A.keyboard.down(key); await sleep(hold); await A.keyboard.up(key);
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const out = 'D:/WB/smallfigure.com/arena/outputs/';
  const stamp = Date.now();
  const ctxA = await newCtx(browser), ctxB = await newCtx(browser);
  const A = await ctxA.newPage(), B = await ctxB.newPage();
  const errs = [], missing = [];
  for (const p of [A, B]) {
    p.on('pageerror', e => errs.push(String(e)));
    p.on('console', m => {
      if (m.type() !== 'error') return;
      const t = m.text();
      if (/Failed to load resource/.test(t)) missing.push(t); else errs.push(t);
    });
  }

  try {
    await register(A, `v3a_${stamp}@test.com`, 'testpass123');
    await register(B, `v3b_${stamp}@test.com`, 'testpass123');

    // ---- 出招表 ----
    await A.click('#btnMovesLobby');
    await A.waitForSelector('#movesModal:not(.hidden)', { timeout: 8000 });
    const rows = await A.locator('#moveList .move-row').count();
    const moveText = await A.locator('#moveList').innerText();
    ok('出招表列出全部指令', rows >= 7, 'rows=' + rows);
    ok('出招表含搓招方向符号', /↓↘→/.test(moveText) && /←↙↓↘→/.test(moveText), moveText.slice(0, 80));
    ok('出招表含旋风腿与组合键', /旋风腿/.test(moveText) && /闪身/.test(moveText) && /崩防/.test(moveText));
    await A.click('#btnCloseMoves');
    await sleep(250);

    // ---- 房号双人局：B 是全程不动的木桩 ----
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
    ok('双方进入对战并拿到实时快照', !!st0, JSON.stringify(st0));
    if (!st0) throw new Error('对局没有进入 fight');
    const EXIT = st0.facing === 1 ? 'KeyA' : 'KeyD';           // 远离木桩
    const FWD = st0.facing === 1 ? 'KeyD' : 'KeyA';            // 朝木桩

    // ---- 服务端 60Hz 循环必须一直在走（曾一个 throw 就永久定格）----
    const fa = (await snapOf(A)).f;
    await sleep(450);
    const fb = (await snapOf(A)).f;
    ok('服务端循环持续出帧', fb - fa >= 12, `frame ${fa} -> ${fb}`);

    // ---- 攒气：重拳 34~78 判定盒，木桩站着不动，稳吃 ----
    const foeHp0 = (await snapOf(A)).foeHp;
    let meter = 0;
    for (let i = 0; i < 24; i++) {
      const s = await snapOf(A);
      if (!s || s.meter >= 34) break;
      if (s.dx > 70) await closeIn(A, FWD, 55, 1200);
      if (['idle', 'walk', 'guard'].includes((await snapOf(A)).state)) await tap(A, 'KeyK', 80);
      await sleep(300);
      const n = await snapOf(A);
      meter = n ? n.meter : meter;
    }
    const foeHp1 = (await snapOf(A)).foeHp;
    ok('重拳能打中木桩并积攒气力', foeHp0 - foeHp1 > 0 && meter > 0,
      `dmg=${foeHp0 - foeHp1} meter=${meter}`);

    // ---- 搓 ↓↘→ + 拳 ----
    // 伤害要从「搓之前」的血量算起：飞道具可能在我们采到抬手那一帧之前就已经命中了
    let qcf = null, qcfBase = null, qcfDmg = 0;
    for (let attempt = 0; attempt < 3 && !qcf; attempt++) {
      const pre = await waitFree(A);
      if (!pre || pre.meter < 30) { await tap(A, 'KeyK', 80); await sleep(280); continue; }
      qcfBase = pre.foeHp;
      await A.keyboard.down('KeyS'); await sleep(55);
      await A.keyboard.up('KeyS'); await A.keyboard.down(FWD); await sleep(45);
      await tap(A, 'KeyJ', 80);
      for (let i = 0; i < 8; i++) {
        await sleep(40);
        const s = await snapOf(A);
        if (s && s.move === '龙吟波') { qcf = s; break; }
      }
      await A.keyboard.up(FWD);
      if (!qcf) await sleep(500);
    }
    if (qcf && qcfBase != null) {
      let min = qcfBase;
      for (let i = 0; i < 16; i++) {
        await sleep(45);
        const s = await snapOf(A);
        if (s && s.foeHp < min) min = s.foeHp;
      }
      qcfDmg = qcfBase - min;
    }
    ok('搓 ↓↘→ + P 出必杀「龙吟波」', !!qcf, JSON.stringify(qcf));
    ok('龙吟波真的打到对手（扣血）', qcfDmg > 0, 'dmg=' + qcfDmg);
    await sleep(700);

    // ---- 搓 ↓↙← + 脚：旋风腿（旋转动作 + 多段） ----
    let spin = null, spinDmg = 0;
    for (let attempt = 0; attempt < 4 && !spin; attempt++) {
      const pre = await waitFree(A);
      if (!pre) break;
      await closeIn(A, FWD, 55, 1500);
      const near = await snapOf(A);
      if (!near || near.dx > 75) { await sleep(300); continue; }
      const before = near.foeHp;
      await A.keyboard.down('KeyS'); await sleep(55);
      await A.keyboard.down(EXIT); await sleep(55);
      await A.keyboard.up('KeyS'); await sleep(30);
      await tap(A, 'KeyU', 80);
      for (let i = 0; i < 10; i++) {
        await sleep(40);
        const s = await snapOf(A);
        if (s && s.move === '旋风腿') { spin = s; break; }
      }
      await A.keyboard.up(EXIT);
      if (spin) {
        await A.screenshot({ path: out + 'arena_spin_v3.png' });
        let min = before;
        for (let i = 0; i < 14; i++) {
          await sleep(45);
          const s = await snapOf(A);
          if (s && s.foeHp < min) min = s.foeHp;
        }
        spinDmg = before - min;
        break;
      }
      await sleep(600);
    }
    ok('搓 ↓↙← + K 出旋风腿', !!spin, JSON.stringify(spin));
    // 3 段 × 36 伤害，单段最多 36，所以 >= 60 才能证明「多段」
    ok('旋风腿是多段命中', spinDmg >= 60, 'dmg=' + spinDmg);

    // 帧表是纯数据，直接查表，别去猜烘焙缓存命中了哪一帧
    const frameTab = await A.evaluate(() => {
      const R = window.__renderer, T = R && R.ANIMS;
      if (!T || !T.spin) return null;
      const sp = T.spin, at = T.attack || {};
      return {
        total: sp.total, keys: sp.keys ? sp.keys.length : 0, spin: !!sp.spin,
        sameAsAttack: JSON.stringify(sp.keys) === JSON.stringify(at.keys)
      };
    });
    ok('旋风腿有独立帧表', !!frameTab && frameTab.spin && frameTab.total >= 30 &&
      frameTab.keys >= 6 && !frameTab.sameAsAttack, JSON.stringify(frameTab));
    await sleep(800);

    // ---- LP+LK = 闪身 ----
    let dodge = null;
    for (let attempt = 0; attempt < 3 && !dodge; attempt++) {
      await waitFree(A);
      await A.keyboard.down('KeyJ');
      await A.keyboard.down('KeyU');
      for (let i = 0; i < 7; i++) {
        await sleep(35);
        const s = await snapOf(A);
        if (s && s.state === 'dodge') { dodge = s; break; }
      }
      await A.keyboard.up('KeyJ'); await A.keyboard.up('KeyU');
      if (!dodge) await sleep(450);
    }
    ok('轻拳 + 轻脚 出闪身（14 帧无敌）', !!dodge, JSON.stringify(dodge));

    // ---- HP+HK = 崩防撞 ----
    let gb = null;
    for (let attempt = 0; attempt < 3 && !gb; attempt++) {
      await waitFree(A);
      await A.keyboard.down('KeyK');
      await A.keyboard.down('KeyI');
      for (let i = 0; i < 7; i++) {
        await sleep(35);
        const s = await snapOf(A);
        if (s && s.move === '崩防撞') { gb = s; break; }
      }
      await A.keyboard.up('KeyK'); await A.keyboard.up('KeyI');
      if (!gb) await sleep(450);
    }
    ok('重拳 + 重脚 出崩防撞（破防 22 帧）', !!gb, JSON.stringify(gb));

    // ---- 输入记录条 ----
    const inputInfo = await A.evaluate(() => {
      const r = window.__renderer, h = r.inputHist || [];
      return { len: h.length, last: h.slice(-6) };
    });
    ok('画布记录了输入历史', inputInfo.len > 10, JSON.stringify(inputInfo));

    // ---- 人声 ----
    const audioInfo = await A.evaluate(async () => {
      const a = window.__audio;
      if (!a || !a.ctx) return { err: 'no ctx' };
      try {
        a.shout('super', { charId: 'tiesha', name: '万佛朝宗' });
        a.shout('fight', { charId: 'baihe' });
        a.shout('hurt', { charId: 'shiseng' });
      } catch (e) { return { err: String(e) }; }
      return { state: a.ctx.state, hasVoice: !!a.voice, voiceGain: a.voice ? a.voice.gain.value : null };
    });
    ok('人声总线存在且 AudioContext 在跑', audioInfo.state === 'running' && audioInfo.hasVoice,
      JSON.stringify(audioInfo));

    // ---- 混音 ----
    const mix = await A.evaluate(() => {
      const a = window.__audio;
      if (!a) return null;
      return { music: a.music.gain.value, sfx: a.sfx.gain.value, master: a.master.gain.value, makeup: a.makeup ? a.makeup.gain.value : null };
    });
    ok('音乐被压到背景位、总增益补足', mix && mix.music < 0.3 && mix.sfx > 1 && mix.makeup >= 1.8, JSON.stringify(mix));

    await A.screenshot({ path: out + 'arena_cmd_v3.png' });
    ok('无 JS 异常 / 无服务端帧错误', errs.length === 0, errs.slice(0, 2).join(' | '));
  } catch (e) {
    ok('验收流程未中断', false, e.message);
  }
  await browser.close();
  const pass = results.filter(r => r.pass).length;
  console.log(`\n===== ${pass}/${results.length} PASS =====`);
  process.exit(pass === results.length ? 0 : 1);
})();
