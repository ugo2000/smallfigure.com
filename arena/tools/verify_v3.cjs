// 指令输入 / 按键组合 / 旋风腿 / 人声 / 循环不停摆 的线上端到端验收
// 用法：NODE_PATH=... node tools/verify_v3.cjs [base]
const { chromium } = require('playwright-core');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe';
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e ? ' :: ' + String(e).slice(0, 240) : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 一次取全：自己 + 对手 + 服务端帧号，判定全靠真快照
const snapOf = p => p.evaluate(() => {
  const a = window.__arena, s = a.getSnap();
  if (!s) return null;
  const side = a.getSide();
  const me = s.p[side], foe = s.p[1 - side];
  return {
    f: s.f, ph: s.phase, run: a.getRunning(),
    // 注意：线上快照里的 move 就是招名字符串（客户端 applySnapshot 才包装成对象）
    state: me.state, move: me.move || null,
    hp: me.hp, meter: me.meter, x: me.x, facing: me.facing,
    foeHp: foe.hp, foeX: foe.x, foeState: foe.state,
    dx: Math.abs(foe.x - me.x)
  };
});

// 等到真正开打（welcome/start 之后快照才有值）
async function waitLive(p, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snapOf(p);
    if (s && s.run && s.ph === 'fight') return s;
    await sleep(120);
  }
  return null;
}

// 等到「能出手」的状态，避免在受身硬直里白搓
async function waitFree(p, ms = 7000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snapOf(p);
    if (s && ['idle', 'walk', 'guard'].includes(s.state)) return s;
    await sleep(60);
  }
  return await snapOf(p);
}

// 贴近到挥拳能够到的距离
async function closeIn(A, FWD, near = 100, ms = 2500) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snapOf(A);
    if (!s || s.dx <= near) return s;
    await A.keyboard.down(FWD);
    await sleep(140);
    await A.keyboard.up(FWD);
    await sleep(40);
  }
  return await snapOf(A);
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    proxy: { server: 'http://127.0.0.1:7897', bypass: 'localhost,127.0.0.1' },
    args: ['--disable-quic', '--autoplay-policy=no-user-gesture-required']
  });
  const out = 'D:/WB/smallfigure.com/arena/outputs/';
  const stamp = Date.now();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: UA });
  const A = await ctx.newPage();
  const errs = [];       // 真正的 JS 异常 / 服务端帧错误
  const missing = [];    // 404 之类，单列不污染主判定
  A.on('pageerror', e => errs.push(String(e)));
  A.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource/.test(t)) missing.push(t);
    else errs.push(t);
  });

  try {
    await A.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await A.waitForSelector('#authView.active', { timeout: 20000 });
    // 注册偶尔会因为代理抖动/接口超时停在 authView，重试几次再放弃
    let entered = false;
    for (let i = 0; i < 3 && !entered; i++) {
      try {
        if (await A.locator('#lobbyView.active').count()) { entered = true; break; }
        await A.click('.tab[data-tab="register"]');
        await A.fill('#regEmail', `v3_${stamp}_${i}@test.com`);
        await A.fill('#regPass', 'testpass123');
        await A.click('#registerForm button[type="submit"]');
        await A.waitForSelector('#lobbyView.active', { timeout: 12000 });
        entered = true;
      } catch (e) {
        const msg = await A.locator('#authMsg').innerText().catch(() => '');
        console.log('注册重试 ' + (i + 1) + '/3 msg=' + JSON.stringify(msg));
        await sleep(1200);
      }
    }
    if (!entered) throw new Error('注册后没进大厅');

    // ---- 出招表：指令必须真的列出来 ----
    await A.click('#btnMovesLobby');
    await A.waitForSelector('#movesModal:not(.hidden)', { timeout: 8000 });
    const rows = await A.locator('#moveList .move-row').count();
    const moveText = await A.locator('#moveList').innerText();
    ok('出招表列出全部指令', rows >= 7, 'rows=' + rows);
    ok('出招表含搓招方向符号', /↓↘→/.test(moveText) && /←↙↓↘→/.test(moveText), moveText.slice(0, 90));
    ok('出招表含旋风腿与组合键', /旋风腿/.test(moveText) && /闪身/.test(moveText) && /崩防/.test(moveText));
    await A.click('#btnCloseMoves');
    await sleep(300);

    // ---- 进人机房 ----
    await A.click('#charGrid .char-card:nth-child(1)');
    await A.click('#btnAI');
    await A.waitForSelector('#gameView.active', { timeout: 40000 });
    const st0 = await waitLive(A);
    ok('进入对战并拿到实时快照', !!st0, JSON.stringify(st0));
    if (!st0) throw new Error('对局没有进入 fight');
    const facing = st0.facing;
    // 方向键：W 上 / S 下 / A 左 / D 右；6=朝对手，4=背对手
    const FWD = facing === 1 ? 'KeyD' : 'KeyA';
    const BACK = facing === 1 ? 'KeyA' : 'KeyD';

    // ---- 0) 服务端 60Hz 循环必须一直在走（曾经一 throw 就永久定格）----
    const fa = (await snapOf(A)).f;
    await sleep(450);
    const fb = (await snapOf(A)).f;
    ok('服务端循环持续出帧', fb - fa >= 12, `frame ${fa} -> ${fb}`);

    // ---- 1) 攒气：打中才算，所以要真的贴上去挥拳；被对面打也会涨气 ----
    // 轻拳的判定盒只有 30~64，站着抡基本全打空；重拳 34~78、攒 10 点，才是攒气的正解。
    let meter = 0;
    const tMeter = Date.now();
    for (let i = 0; i < 28 && meter < 34 && Date.now() - tMeter < 16000; i++) {
      let s = await snapOf(A);
      if (!s) continue;
      if (s.dx > 78) { await closeIn(A, FWD, 68, 1200); s = await snapOf(A); }
      if (s && !['idle', 'walk', 'guard'].includes(s.state)) { await sleep(120); continue; }
      // 用 down/up 保证掩码里真的出现过按键（press 的 down+up 可能压在同一帧上直接丢掉）
      await A.keyboard.down('KeyK'); await sleep(80); await A.keyboard.up('KeyK');
      await sleep(240);
      const n = await snapOf(A);
      meter = n ? n.meter : meter;
    }
    ok('重拳能打中并攒到必杀所需的气', meter >= 30, 'meter=' + meter);

    // ---- 2) 搓 ↓↘→ + 拳 出必杀 ----
    let qcf = null;
    for (let attempt = 0; attempt < 4 && !qcf; attempt++) {
      let pre = await waitFree(A);
      if (!pre || pre.meter < 30) {
        // 气不够就再打两下，别拿 20 点的气硬搓
        for (let k = 0; k < 5; k++) {
          const s = await snapOf(A);
          if (!s || s.meter >= 32) break;
          if (s.dx > 78) await closeIn(A, FWD, 68, 1200);
          await A.keyboard.down('KeyK'); await sleep(80); await A.keyboard.up('KeyK');
          await sleep(230);
        }
        pre = await waitFree(A);
        if (!pre || pre.meter < 30) { await sleep(300); continue; }
      }
      await closeIn(A, FWD, 130, 700);
      await A.keyboard.down('KeyS'); await sleep(55);
      await A.keyboard.up('KeyS'); await A.keyboard.down(FWD); await sleep(45);
      await A.keyboard.down('KeyJ'); await sleep(80); await A.keyboard.up('KeyJ');
      for (let i = 0; i < 8; i++) {
        await sleep(40);
        const s = await snapOf(A);
        if (s && s.move === '龙吟波') { qcf = s; break; }
      }
      await A.keyboard.up(FWD);
      if (!qcf) await sleep(500);
    }
    ok('搓 ↓↘→ + P 出必杀「龙吟波」', !!qcf, JSON.stringify(qcf));
    await sleep(600);

    // ---- 3) 搓 ↓↙← + 脚 出旋风腿（旋转动作） ----
    let spin = null;
    for (let attempt = 0; attempt < 6 && !spin; attempt++) {
      const pre = await waitFree(A);
      if (!pre) break;
      const before = pre.foeHp;
      await closeIn(A, FWD, 110, 800);
      await A.keyboard.down('KeyS'); await sleep(55);
      await A.keyboard.down(BACK); await sleep(55);
      await A.keyboard.up('KeyS'); await sleep(30);
      await A.keyboard.down('KeyU'); await sleep(80); await A.keyboard.up('KeyU');
      for (let i = 0; i < 10; i++) {
        await sleep(40);
        const s = await snapOf(A);
        if (s && s.move === '旋风腿') { spin = s; break; }
      }
      await A.keyboard.up(BACK);
      if (spin) {
        await A.screenshot({ path: out + 'arena_spin_v3.png' });
        await sleep(700);
        const after = await snapOf(A);
        ok('旋风腿是多段命中', after && before - after.foeHp >= 60, `foe hp ${before} -> ${after && after.foeHp}`);
        break;
      }
      await sleep(700);
    }
    ok('搓 ↓↙← + K 出旋风腿', !!spin, JSON.stringify(spin));

    // 帧表是纯数据，直接查表，别去猜烘焙缓存命中了哪一帧
    const frameTab = await A.evaluate(() => {
      const R = window.__renderer;
      const A2 = R && R.ANIMS;
      if (!A2 || !A2.spin) return null;
      const sp = A2.spin, at = A2.attack || {};
      return {
        total: sp.total, keys: sp.keys ? sp.keys.length : 0, spin: !!sp.spin,
        sameAsAttack: JSON.stringify(sp.keys) === JSON.stringify(at.keys)
      };
    });
    ok('旋风腿有独立帧表', !!frameTab && frameTab.spin && frameTab.total >= 30 &&
      frameTab.keys >= 6 && !frameTab.sameAsAttack, JSON.stringify(frameTab));
    await sleep(900);

    // ---- 4) 按键组合：轻拳 + 轻脚 = 闪身 ----
    let dodge = null;
    for (let attempt = 0; attempt < 4 && !dodge; attempt++) {
      await waitFree(A);
      await A.keyboard.down('KeyJ');
      await A.keyboard.down('KeyU');
      for (let i = 0; i < 7; i++) {
        await sleep(35);
        const s = await snapOf(A);
        if (s && s.state === 'dodge') { dodge = s; break; }
      }
      await A.keyboard.up('KeyJ'); await A.keyboard.up('KeyU');
      if (!dodge) await sleep(500);
    }
    ok('轻拳 + 轻脚 出闪身（14 帧无敌）', !!dodge, JSON.stringify(dodge));

    // ---- 5) 按键组合：重拳 + 重脚 = 崩防撞 ----
    let gb = null;
    for (let attempt = 0; attempt < 4 && !gb; attempt++) {
      await waitFree(A);
      await A.keyboard.down('KeyK');
      await A.keyboard.down('KeyI');
      for (let i = 0; i < 7; i++) {
        await sleep(35);
        const s = await snapOf(A);
        if (s && s.move === '崩防撞') { gb = s; break; }
      }
      await A.keyboard.up('KeyK'); await A.keyboard.up('KeyI');
      if (!gb) await sleep(500);
    }
    ok('重拳 + 重脚 出崩防撞（破防 22 帧）', !!gb, JSON.stringify(gb));

    // ---- 6) 输入记录条 ----
    const inputInfo = await A.evaluate(() => {
      const r = window.__renderer;
      const h = r.inputHist || [];
      return { len: h.length, last: h.slice(-6) };
    });
    ok('画布记录了输入历史', inputInfo.len > 10, JSON.stringify(inputInfo));

    // ---- 7) 人声 ----
    const audioInfo = await A.evaluate(async () => {
      const a = window.__audio;
      if (!a || !a.ctx) return { err: 'no ctx' };
      const before = a.ctx.currentTime;
      try {
        a.shout('super', { charId: 'tiesha', name: '万佛朝宗' });
        a.shout('fight', { charId: 'baihe' });
        a.shout('hurt', { charId: 'shiseng' });
      } catch (e) { return { err: String(e) }; }
      return { state: a.ctx.state, hasVoice: !!a.voice, voiceGain: a.voice ? a.voice.gain.value : null, t: before };
    });
    ok('人声总线存在且 AudioContext 在跑', audioInfo.state === 'running' && audioInfo.hasVoice,
      JSON.stringify(audioInfo));

    // ---- 8) 混音：BGM 在背景位 ----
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
