// 确定性格斗引擎：浏览器与 Durable Object 共用。纯逻辑，无 DOM。
// 固定 60Hz tick，输入为位掩码，相同输入序列必得相同结果。
import { STAGE_W, GROUND_Y, ROUND_TIME, MAX_HP, MAX_METER, ROUNDS_TO_WIN, BTN, charById, buildMoves } from './consts.js';

const GRAV = 0.86;
const FRICTION = 0.80;

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function sign(v) { return v < 0 ? -1 : (v > 0 ? 1 : 0); }

// 方向数字（小键盘记法 1~9，5 为中立）。
// 关键：6 是「朝对手」而不是「向右」——搓招是相对朝向的，
// 这样玩家面对左边时依旧搓 ↓↘→，手感才和街机一致。
function dirNum(f, input) {
  const up = input & BTN.UP, dn = input & BTN.DOWN;
  const l = input & BTN.LEFT, r = input & BTN.RIGHT;
  const fwd = f.facing === 1 ? r : l;
  const back = f.facing === 1 ? l : r;
  let n = 5;
  if (dn) n = 2; else if (up) n = 8;
  if (fwd) n += 1;
  else if (back) n -= 1;
  return n;
}

function makeFighter(side, charId) {
  const c = charById(charId);
  const stats = c.stats;
  return {
    side,                       // 0 左 / 1 右
    charId, char: c,
    moves: buildMoves(stats, c.specials),
    x: side === 0 ? 300 : 700, y: GROUND_Y,
    vx: 0, vy: 0,
    facing: side === 0 ? 1 : -1,
    hp: MAX_HP, meter: 0,
    state: 'idle',              // idle/walk/crouch/jump/attack/block/hitstun/blockstun/knockdown/ko/win
    stateFrame: 0,
    move: null, moveFrame: 0, moveHit: false,
    stun: 0, blockstun: 0,
    jumpCount: 0,
    combo: 0, comboTimer: 0,
    guard: false,               // 本 tick 是否成功防御
    hitFlash: 0,
    superFlash: 0,
    armor: 0,                   // 护甲：受轻击不中断
    prev: null,                 // 上一帧快照（渲染插值用，不参与逻辑）
    wins: 0,
    // ---- 指令输入 ----
    cmdBuf: [],                 // 最近的方向序列 [{d, f}]
    pressF: { LP: -999, HP: -999, LK: -999, HK: -999 },  // 各攻击键最后按下帧，用于组合键
    hitSlot: -1,                // 多段招当前命中的段号
    dodgeFrame: 0
  };
}

export class FightEngine {
  constructor(charA, charB, seed = 1) {
    this.p = [makeFighter(0, charA), makeFighter(1, charB)];
    this.frame = 0;
    this.round = 1;
    this.time = ROUND_TIME * 60;
    this.phase = 'intro';       // intro/fight/roundEnd/matchEnd
    this.phaseFrame = 0;
    this.projectiles = [];
    this.events = [];           // 本 tick 事件，供音效/特效消费
    this.winner = -1;
    this.roundWinner = -1;
    this.rng = seed >>> 0 || 1;
    this.hitStop = 0;
  }
  rand() { // xorshift32，确定性
    let x = this.rng;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.rng = x >>> 0;
    return this.rng / 4294967296;
  }
  emit(type, data) { this.events.push(Object.assign({ type, t: this.frame }, data || {})); }

  // 每 tick 消费事件（消费后清空）
  drainEvents() { const e = this.events; this.events = []; return e; }

  start() { this.phase = 'intro'; this.phaseFrame = 0; this.time = ROUND_TIME * 60; }

  resetRound() {
    for (let i = 0; i < 2; i++) {
      const f = this.p[i], c = f.char, stats = c.stats;
      f.x = i === 0 ? 300 : 700; f.y = GROUND_Y; f.vx = 0; f.vy = 0;
      f.facing = i === 0 ? 1 : -1; f.hp = MAX_HP;
      f.state = 'idle'; f.stateFrame = 0; f.move = null; f.moveFrame = 0; f.moveHit = false;
      f.stun = 0; f.blockstun = 0; f.jumpCount = 0; f.combo = 0; f.comboTimer = 0;
      f.guard = false; f.hitFlash = 0; f.superFlash = 0; f.armor = 0;
      f.cmdBuf = []; f.hitSlot = -1;
      f.pressF = { LP: -999, HP: -999, LK: -999, HK: -999 };
      // meter 跨回合保留一半
      f.meter = Math.floor(f.meter / 2);
      f.moves = buildMoves(stats, c.specials);
    }
    this.projectiles = [];
    this.time = ROUND_TIME * 60;
    this.hitStop = 0;
    this.roundWinner = -1;
    this.phase = 'intro'; this.phaseFrame = 0;
  }

  // 主动作：输入为两个位掩码
  step(inA, inB) {
    const inputs = [inA | 0, inB | 0];
    if (this.hitStop > 0) { this.hitStop--; return; }

    // 阶段推进
    if (this.phase === 'intro') {
      this.phaseFrame++;
      if (this.phaseFrame >= 90) { this.phase = 'fight'; this.phaseFrame = 0; this.emit('fight'); }
      return;
    }
    if (this.phase === 'roundEnd') {
      this.phaseFrame++;
      if (this.phaseFrame >= 150) {
        if (this.winner >= 0) { this.phase = 'matchEnd'; this.phaseFrame = 0; this.emit('matchEnd', { winner: this.winner }); }
        else { this.round++; this.resetRound(); }
      }
      return;
    }
    if (this.phase === 'matchEnd') { this.phaseFrame++; return; }

    this.frame++;
    if (this.time > 0) this.time--;

    // 记录上一帧（渲染插值，不参与逻辑）
    for (const f of this.p) f.prev = { x: f.x, y: f.y, facing: f.facing, state: f.state, moveFrame: f.moveFrame };
    const prevProj = this.projectiles.map(p => ({ x: p.x, y: p.y }));

    for (let i = 0; i < 2; i++) this.updateFighter(this.p[i], inputs[i], this.p[1 - i]);
    this.updateProjectiles(prevProj);

    // 推挤分离
    this.separate();

    // 时间到：比血量
    if (this.time <= 0 && this.phase === 'fight') {
      const a = this.p[0].hp, b = this.p[1].hp;
      this.endRound(a === b ? -1 : (a > b ? 0 : 1), 'time');
    }
  }

  endRound(winnerIdx, reason) {
    if (this.phase !== 'fight') return;
    this.roundWinner = winnerIdx;
    if (winnerIdx >= 0) {
      this.p[winnerIdx].wins++;
      if (this.p[winnerIdx].wins >= ROUNDS_TO_WIN) this.winner = winnerIdx;
    }
    this.phase = 'roundEnd'; this.phaseFrame = 0;
    for (const f of this.p) {
      f.state = f.hp <= 0 ? 'ko' : (f === this.p[winnerIdx] ? 'win' : 'idle');
      f.move = null;
    }
    this.emit('roundEnd', { winner: winnerIdx, reason });
  }

  // 记录方向序列。只在方向变化时入队，避免按住一个方向把缓冲刷满。
  recordCmd(f, input) {
    const d = dirNum(f, input);
    const buf = f.cmdBuf;
    const last = buf[buf.length - 1];
    if (!last || last.d !== d) {
      buf.push({ d, f: this.frame });
      if (buf.length > 16) buf.shift();
    }
  }

  // 从最新方向向前倒着匹配。中间允许出现多余方向（键盘不会经过斜方向，
  // 玩家也会多拨一两下），只要关键方向按顺序出现且都在时间窗内就算成立。
  matchMotion(f, pattern, win) {
    const buf = f.cmdBuf;
    const w = win || 26;
    let pi = pattern.length - 1;
    let tLast = this.frame;
    for (let i = buf.length - 1; i >= 0 && pi >= 0; i--) {
      const e = buf[i];
      if (tLast - e.f > w) break;
      if (e.d === pattern[pi]) { pi--; tLast = e.f; }
    }
    return pi < 0;
  }

  updateFighter(f, input, foe) {
    // 计时器衰减
    if (f.hitFlash > 0) f.hitFlash--;
    if (f.superFlash > 0) f.superFlash--;
    if (f.armor > 0) f.armor--;
    if (f.comboTimer > 0 && --f.comboTimer === 0) f.combo = 0;

    const pressed = (bit) => (input & bit) && !(f._prevInput & bit);
    const down = (bit) => !!(input & bit);

    // 指令缓冲：每一个 tick 都把当前相对方向记进去，搓招判定全靠它
    this.recordCmd(f, input);
    if (pressed(BTN.LP)) f.pressF.LP = this.frame;
    if (pressed(BTN.HP)) f.pressF.HP = this.frame;
    if (pressed(BTN.LK)) f.pressF.LK = this.frame;
    if (pressed(BTN.HK)) f.pressF.HK = this.frame;

    // 朝向：始终面向对手。对手越过身后时，即使正在攻击/受击也要转身，
    // 否则会出现「背对对手出拳」。贴身重叠时保留原朝向，避免来回抖动。
    const wantFacing = foe.x >= f.x ? 1 : -1;
    if (!['attack', 'hitstun', 'blockstun', 'knockdown'].includes(f.state) ||
        (wantFacing !== f.facing && Math.abs(foe.x - f.x) > 24)) {
      f.facing = wantFacing;
    }

    // ---------- 闪身（无敌位移） ----------
    if (f.state === 'dodge') {
      f.stateFrame++;
      const p = f.stateFrame / 14;
      // 先快后慢地向后滑，重心压低。无敌帧靠 state 判定，不依赖 move。
      if (f.stateFrame < 14) {
        f.x = clamp(f.x - f.facing * (7.5 * (1 - p) + 1.2), 30, STAGE_W - 30);
      }
      if (f.stateFrame >= 14) { f.state = 'idle'; f.stateFrame = 0; }
      f._prevInput = input;
      return;
    }

    // ---------- 受击硬直 ----------
    if (f.state === 'hitstun' || f.state === 'blockstun') {
      f.stun--;
      if (f.stun <= 0) { f.state = 'idle'; f.stateFrame = 0; }
      f._prevInput = input;
      return;
    }
    if (f.state === 'knockdown') {
      f.stun--;
      if (f.stun <= 0) { f.state = 'idle'; f.stateFrame = 0; }
      f._prevInput = input;
      return;
    }
    if (f.state === 'ko' || f.state === 'win') { f._prevInput = input; return; }

    // ---------- 攻击状态机 ----------
    if (f.state === 'attack') {
      const m = f.move;
      f.moveFrame++;
      const total = m.startup + m.active + m.recovery;
      // 组合键可以在起手阶段打断普通技：两个键总有一前一后（键盘扫描不是同一毫秒），
      // 这里给 1~3 帧的容错，否则「闪身」在真人手上几乎按不出来。
      // 窗口不能只等于 startup：轻拳起手只有 4 帧（67ms），真人双键间隔
      // 轻松超过它，网络对战加上往返延迟更是必然漏判。给到 10 帧（167ms）
      // 仍然要求两键同时按住，不会把正常的连按误认成组合。
      if (f.moveFrame <= Math.max(m.startup, 10) && !m.special && !m.super) {
        if (down(BTN.LP) && down(BTN.LK)) { this.startDodge(f); f._prevInput = input; return; }
        if (down(BTN.HP) && down(BTN.HK)) { this.startMove(f, 'gb'); f._prevInput = input; return; }
        // 新组合技同样吃这个容错窗口：先按下的那一键已经出了普通拳，
        // 第二键在 startup 内补上时直接取消成组合技，真人手速才按得出来。
        if (down(BTN.LP) && down(BTN.HP) && f.meter >= 30) { this.startMove(f, 'beam'); f._prevInput = input; return; }
        if (down(BTN.LK) && down(BTN.HK)) { this.startMove(f, 'handspin'); f._prevInput = input; return; }
        if (down(BTN.LP) && down(BTN.HK) && f.meter >= 30) { this.startMove(f, 'rise'); f._prevInput = input; return; }
        if (down(BTN.HP) && down(BTN.LK) && f.meter >= 20) { this.startMove(f, 'phantom'); f._prevInput = input; return; }
      }
      // 必杀移动
      if (m.special && m.name && f.moveFrame <= m.startup) {
        if (f.charId === 'zuixian') { f.x += f.facing * 8; } // 醉步闪突进
      }
      // 判定帧。多段招（旋风腿）按 hitGap 分段重置命中标记，才能踢出连环多下。
      if (f.moveFrame > m.startup && f.moveFrame <= m.startup + m.active) {
        if (m.hitGap) {
          const slot = Math.floor((f.moveFrame - m.startup - 1) / m.hitGap);
          if (slot !== f.hitSlot) { f.hitSlot = slot; f.moveHit = false; }
        }
        if (!f.moveHit) this.tryHit(f, foe, m);
      }
      // 可取消：命中后必杀取消
      if (f.moveHit && !m.special && m.startup + m.active + 2 <= f.moveFrame) {
        if (pressed(BTN.SP) && f.meter >= 30) { this.startMove(f, 'sp'); f._prevInput = input; return; }
        if (pressed(BTN.DP) && f.meter >= 30) { this.startMove(f, 'dp'); f._prevInput = input; return; }
        if (pressed(BTN.SUP) && f.meter >= 100) { this.startMove(f, 'sup'); f._prevInput = input; return; }
      }
      if (f.moveFrame >= total) { f.state = 'idle'; f.stateFrame = 0; f.move = null; }
      this.applyPhysics(f);
      f._prevInput = input;
      return;
    }

    f.stateFrame++;

    // ---------- 防御 ----------
    const back = down(f.facing === 1 ? BTN.LEFT : BTN.RIGHT);
    f.guard = back && f.y === GROUND_Y;

    // ---------- 起招 ----------
    let started = false;

    // ① 按键组合。四种两键组合互不重叠：
    //    LP+LK 闪身 / HP+HK 崩防 / LP+HP 光波刃 / LK+HK 倒立风车
    //    LP+HK 旋身升龙 / HP+LK 影袭。先判耗气够不够，不够就让它退化成普通单键。
    if ((pressed(BTN.LP) && down(BTN.LK)) || (pressed(BTN.LK) && down(BTN.LP))) {
      this.startDodge(f); started = true;
    } else if ((pressed(BTN.HP) && down(BTN.HK)) || (pressed(BTN.HK) && down(BTN.HP))) {
      this.startMove(f, 'gb'); started = true;
    } else if ((pressed(BTN.LP) && down(BTN.HP)) || (pressed(BTN.HP) && down(BTN.LP))) {
      if (f.meter >= 30) { this.startMove(f, 'beam'); started = true; }
    } else if ((pressed(BTN.LK) && down(BTN.HK)) || (pressed(BTN.HK) && down(BTN.LK))) {
      this.startMove(f, 'handspin'); started = true;
    } else if ((pressed(BTN.LP) && down(BTN.HK)) || (pressed(BTN.HK) && down(BTN.LP))) {
      if (f.meter >= 30) { this.startMove(f, 'rise'); started = true; }
    } else if ((pressed(BTN.HP) && down(BTN.LK)) || (pressed(BTN.LK) && down(BTN.HP))) {
      if (f.meter >= 20) { this.startMove(f, 'phantom'); started = true; }
    }

    // ② 搓招。判定顺序必须是「最长指令优先」：
    //    ←↙↓↘→(41236) 的前半段就是 ↓↙←(214)，先判 214 的话超必杀永远出不来。
    if (!started) {
      const punch = pressed(BTN.LP) || pressed(BTN.HP);
      const kick = pressed(BTN.LK) || pressed(BTN.HK);
      if (punch || kick) {
        // 新搓招必须放最前：→↓→ 的尾巴本身就是 →↓，晚判会被升龙掌截走。
        if (kick && f.meter >= 50 && this.matchMotion(f, [6, 2, 6])) this.startMove(f, 'wheel');
        else if (punch && f.meter >= MAX_METER && this.matchMotion(f, [4, 2, 6])) this.startMove(f, 'sup');
        else if (punch && f.meter >= 30 && this.matchMotion(f, [6, 2])) this.startMove(f, 'dp');
        else if (punch && f.meter >= 30 && this.matchMotion(f, [2, 6])) this.startMove(f, 'sp');
        else if (kick && f.y === GROUND_Y && this.matchMotion(f, [2, 4])) this.startMove(f, 'spin');
        if (f.state === 'attack') { started = true; f.cmdBuf.length = 0; }
      }
    }

    // ③ 单键简易模式（保留：不搓招也能直接出必杀）
    if (!started) {
      if (pressed(BTN.SUP) && f.meter >= MAX_METER) { this.startMove(f, 'sup'); started = true; }
      else if (pressed(BTN.SP) && f.meter >= 30) { this.startMove(f, 'sp'); started = true; }
      else if (pressed(BTN.DP) && f.meter >= 30) { this.startMove(f, 'dp'); started = true; }
      else if (pressed(BTN.LP)) { this.startMove(f, this.prefix(f, 'lp')); started = true; }
      else if (pressed(BTN.HP)) { this.startMove(f, this.prefix(f, 'hp')); started = true; }
      else if (pressed(BTN.LK)) { this.startMove(f, this.prefix(f, 'lk')); started = true; }
      else if (pressed(BTN.HK)) { this.startMove(f, this.prefix(f, 'hk')); started = true; }
    }
    if (started) { f._prevInput = input; return; }

    // ---------- 跳跃 ----------
    if (f.y === GROUND_Y && pressed(BTN.UP)) {
      const j = f.char.stats.jump;
      f.vy = -(15.5 + j * 0.35);
      f.y -= 1;
      f.jumpCount = 1;
      f.state = 'jump'; f.stateFrame = 0;
      this.emit('jump', { side: f.side });
    }
    // 二段跳（白鹤）
    if (f.y < GROUND_Y && f.vy > -2 && f.charId === 'baihe' && f.jumpCount < 2 && pressed(BTN.UP)) {
      f.vy = -13; f.jumpCount = 2;
      this.emit('jump', { side: f.side, double: true });
    }

    // ---------- 移动 ----------
    // 按住背离对手的方向是「后撤步」：既保持防御，也确实在后退（以前写死 vx=0，人物退不动）
    const speed = 3.1 + f.char.stats.speed * 0.42;
    const atWall = (dir) => (dir < 0 ? f.x <= 31 : f.x >= STAGE_W - 31);
    if (f.y === GROUND_Y) {
      if (down(BTN.DOWN)) { f.state = 'crouch'; f.vx = 0; }
      else if (f.guard) {
        f.vx = -f.facing * speed * 0.78;
        f.state = atWall(-f.facing) ? 'idle' : 'walk';
      }
      else if (down(BTN.LEFT)) { f.vx = -speed; f.state = atWall(-1) ? 'idle' : 'walk'; }
      else if (down(BTN.RIGHT)) { f.vx = speed; f.state = atWall(1) ? 'idle' : 'walk'; }
      else { f.vx = 0; f.state = 'idle'; }
    } else {
      if (down(BTN.LEFT)) f.vx = -speed * 0.92;
      else if (down(BTN.RIGHT)) f.vx = speed * 0.92;
      else f.vx *= 0.98;
      f.state = 'jump';
    }

    this.applyPhysics(f);
    f._prevInput = input;
  }

  prefix(f, base) {
    if (f.y < GROUND_Y - 2) return 'j' + base;
    if (f.state === 'crouch') return 'c' + base;
    return base;
  }

  startDodge(f) {
    if (f.state === 'dodge') return;
    f.state = 'dodge'; f.stateFrame = 0;
    f.move = null; f.moveHit = false;
    this.emit('dodge', { side: f.side });
  }

  startMove(f, key) {
    const m = f.moves[key];
    if (!m) return;
    if (m.dodge) { this.startDodge(f); return; }
    f.state = 'attack'; f.stateFrame = 0;
    f.move = m; f.moveFrame = 0; f.moveHit = false; f.hitSlot = -1;
    if (m.meter > 0) f.meter = clamp(f.meter - m.meter, 0, MAX_METER);
    const newCombo = m.beam || m.rise || m.phantom || m.wheel;
    if (m.super) { f.superFlash = 40; this.emit('super', { side: f.side, name: m.name }); this.hitStop = 10; }
    else if (m.spin) { this.emit('spin', { side: f.side, name: m.name }); }
    else if (m.guardBreak) { this.emit('gb', { side: f.side, name: m.name }); }
    else if (m.special && !newCombo) this.emit('special', { side: f.side, name: m.name });
    else if (!m.special && !m.handspin) this.emit('swing', { side: f.side, heavy: key.startsWith('h') });

    // 飞行道具 / 特殊位移
    if (f.charId === 'longying' && key === 'sp') this.spawnProjectile(f, 'wave');
    if (f.charId === 'baihe' && key === 'sp') { f.vy = -8; f.vx = f.facing * 9; this.emit('dive', { side: f.side }); }
    if (f.charId === 'zuixian' && key === 'sp') { f.x = clamp(f.x + f.facing * 80, 40, STAGE_W - 40); this.emit('blink', { side: f.side }); }
    if (f.charId === 'shiseng' && key === 'sp') { f.armor = 40; this.emit('armor', { side: f.side }); }
    if (f.charId === 'longying' && key === 'sup') { this.spawnProjectile(f, 'dragon'); }
    if (f.charId === 'tiesha' && key === 'sup') { f.x += f.facing * 30; }

    // 新组合技的专属效果。事件单独发，音效才有各自的音色，不会五招共用
    // 一个 special 提示音；视觉层仍可从 f.move.name 拿到当前招式。
    if (m.beam) {
      this.spawnProjectile(f, 'blade');
      this.emit('beam', { side: f.side, name: m.name });
    }
    if (m.handspin) this.emit('handspin', { side: f.side, name: m.name });
    if (m.rise) { f.vy = -9; this.emit('rise', { side: f.side, name: m.name }); }
    if (m.phantom) {
      // 绕到对手身后并回身面向他。瞬移发生在出招帧，判定盒跟随新朝向，
      // 所以玩家看到的是"人没了，下一瞬背后挨刀"。
      const foe = this.p[1 - f.side];
      if (foe) {
        f.x = clamp(foe.x + f.facing * 56, 40, STAGE_W - 40);
        f.facing = -f.facing;
      }
      this.emit('phantom', { side: f.side, name: m.name });
      this.emit('blink', { side: f.side });
    }
    if (m.wheel) this.emit('wheel', { side: f.side, name: m.name });
  }

  spawnProjectile(f, kind) {
    const dmgMul = 0.8 + f.char.stats.power * 0.08;
    this.projectiles.push({
      kind, owner: f.side, x: f.x + f.facing * 46,
      y: f.y - (kind === 'blade' ? 88 : 78),
      vx: f.facing * (kind === 'dragon' ? 12 : kind === 'blade' ? 14 : 9.5), vy: 0,
      life: kind === 'blade' ? 110 : 150,
      dmg: Math.round((kind === 'dragon' ? 180 : kind === 'blade' ? 105 : 95) * dmgMul),
      w: kind === 'dragon' ? 70 : kind === 'blade' ? 64 : 44,
      h: kind === 'dragon' ? 46 : kind === 'blade' ? 20 : 26,
      hit: false, color: f.char.color
    });
    this.emit('projectile', { side: f.side, kind });
  }

  tryHit(f, foe, m) {
    const [ox, oy, w, h] = m.box;
    const hx = f.x + f.facing * ox - (f.facing === -1 ? w : 0);
    const hy = f.y - oy - h;
    const fh = (foe.state === 'crouch') ? 62 : 88;
    const fw = 34;
    const fx = foe.x - fw / 2, fy = foe.y - fh;

    // 无敌判定
    const inv = m.invuln;
    if (inv && f.moveFrame >= inv[0] && f.moveFrame <= inv[1]) return;

    if (hx < fx + fw && hx + w > fx && hy < fy + fh && hy + h > fy) {
      f.moveHit = true;
      this.resolveHit(f, foe, m, false);
    }
  }

  resolveHit(attacker, defender, m, isProjectile) {
    if (this.phase !== 'fight') return;
    // 无敌 / 护甲
    const dInv = defender.move && defender.move.invuln &&
      defender.moveFrame >= defender.move.invuln[0] && defender.moveFrame <= defender.move.invuln[1];
    if (dInv) { this.emit('whiff', { side: defender.side }); return; }
    // 闪身：整个动作都无敌，擦身而过时给个明确反馈，玩家才知道自己躲对了
    if (defender.state === 'dodge') { this.emit('dodgeWin', { side: defender.side }); return; }
    if (defender.armor > 0 && !m.special && !m.super) {
      defender.hp = Math.max(0, defender.hp - Math.round(m.dmg * 0.3));
      this.emit('armorHit', { side: defender.side });
      return;
    }

    // 防御：按住远离对手的后退键 + 攻击来自正面 + 地面 + 非下段。
    // facing=1（朝右）时正面攻击来自右侧；facing=-1（朝左）时来自左侧。
    const attackFromLeft = attacker.x < defender.x;
    const holdingBack = defender.guard && ((defender.facing === 1 && !attackFromLeft) || (defender.facing === -1 && attackFromLeft));
    const low = m.box && m.box[1] > 108;
    const blocking = holdingBack && !low;

    let dmg = m.dmg || (isProjectile ? m.dmg : 0);
    if (blocking) {
      // 崩防撞：打在防御上反而更赚，直接破防吃满硬直
      if (m.guardBreak) {
        defender.hp = Math.max(0, defender.hp - 1);
        defender.state = 'hitstun'; defender.stun = 22;
        defender.vx = sign(defender.x - attacker.x) * 12;
        defender.move = null;
        attacker.meter = clamp(attacker.meter + (m.meter || 6), 0, MAX_METER);
        this.hitStop = 9;
        this.emit('guardBreak', { side: defender.side, by: attacker.side });
        if (defender.hp <= 0) this.endRound(attacker.side, 'ko');
        return;
      }
      dmg = Math.max(1, Math.round(dmg * 0.08));
      defender.hp = Math.max(0, defender.hp - dmg);
      defender.state = 'blockstun'; defender.stun = m.bstun || 8;
      defender.vx = sign(defender.x - attacker.x) * (m.push || 6);
      attacker.meter = clamp(attacker.meter + Math.round((m.meter || 6) * 0.4), 0, MAX_METER);
      defender.meter = clamp(defender.meter + 4, 0, MAX_METER);
      this.hitStop = 4;
      this.emit('block', { side: defender.side, dmg });
    } else {
      defender.hp = Math.max(0, defender.hp - dmg);
      defender.hitFlash = 10;
      attacker.meter = clamp(attacker.meter + (m.meter || 6) + 4, 0, MAX_METER);
      defender.meter = clamp(defender.meter + Math.round(dmg * 0.06), 0, MAX_METER);
      attacker.combo++; attacker.comboTimer = 90;
      // 旋风腿的最后一踢把对手踢飞，前面几段只是压制
      const lastHitKd = m.lastKnockdown && attacker.hitSlot >= (m.hits || 1) - 1;
      if (m.knockdown || lastHitKd || defender.hp <= 0 || m.launch) {
        defender.state = 'knockdown'; defender.stun = m.launch ? 36 : 46;
        defender.vy = m.launch ? -7 : -9;
      } else {
        defender.state = 'hitstun'; defender.stun = m.stun || 12;
      }
      defender.vx = sign(defender.x - attacker.x) * (m.push || 8);
      defender.move = null;
      this.hitStop = m.super ? 14 : (m.special ? 9 : (m.dmg > 60 ? 6 : 3));
      this.emit('hit', { side: defender.side, by: attacker.side, dmg, combo: attacker.combo, heavy: dmg > 60, super: !!m.super });
    }

    if (defender.hp <= 0) this.endRound(attacker.side, 'ko');
  }

  updateProjectiles(prevProj) {
    for (const p of this.projectiles) {
      p.x += p.vx; p.y += p.vy; p.life--;
      const foe = this.p[1 - p.owner];
      if (!p.hit && foe.state !== 'ko') {
        const fh = foe.state === 'crouch' ? 62 : 88;
        if (p.x + p.w > foe.x - 20 && p.x < foe.x + 20 && p.y + p.h > foe.y - fh && p.y < foe.y) {
          // 金钟罩免疫飞行道具
          if (foe.charId === 'shiseng' && foe.state === 'attack' && foe.move && foe.move.name === '金钟罩') {
            this.emit('armorHit', { side: foe.side }); p.hit = true;
          } else {
            this.resolveHit(this.p[p.owner], foe, { dmg: p.dmg, stun: 18, bstun: 10, push: 12, meter: 5 }, true);
            p.hit = true;
          }
        }
      }
    }
    this.projectiles = this.projectiles.filter(p => p.life > 0 && p.x > -100 && p.x < STAGE_W + 100 && !p.hit);
  }

  applyPhysics(f) {
    if (f.y < GROUND_Y || f.vy < 0) {
      f.vy += GRAV;
      f.y += f.vy;
      if (f.y >= GROUND_Y) { f.y = GROUND_Y; f.vy = 0; f.jumpCount = 0; if (f.state === 'jump') { f.state = 'idle'; this.emit('land', { side: f.side }); } }
    }
    f.x += f.vx;
    if (f.state !== 'hitstun' && f.state !== 'blockstun' && f.state !== 'knockdown') f.vx *= FRICTION;
    f.x = clamp(f.x, 30, STAGE_W - 30);
  }

  separate() {
    const [a, b] = this.p;
    const min = 46;
    const dx = b.x - a.x;
    if (Math.abs(dx) < min && a.y > GROUND_Y - 20 && b.y > GROUND_Y - 20) {
      const push = (min - Math.abs(dx)) / 2;
      const s = dx >= 0 ? 1 : -1;
      a.x -= s * push; b.x += s * push;
      a.x = clamp(a.x, 30, STAGE_W - 30); b.x = clamp(b.x, 30, STAGE_W - 30);
    }
  }

  // 序列化给客户端的快照（精简）
  snapshot() {
    const fs = this.p.map(f => ({
      side: f.side, charId: f.charId, x: Math.round(f.x), y: Math.round(f.y),
      facing: f.facing, hp: Math.round(f.hp), meter: Math.round(f.meter),
      state: f.state, sf: f.stateFrame, mf: f.moveFrame,
      move: f.move ? f.move.name : null, special: !!(f.move && f.move.special),
      combo: f.combo, flash: f.hitFlash, sflash: f.superFlash, guard: f.guard,
      wins: f.wins
    }));
    return {
      f: this.frame, r: this.round, t: this.time, phase: this.phase, pf: this.phaseFrame,
      p: fs, proj: this.projectiles.map(p => ({ kind: p.kind, x: Math.round(p.x), y: Math.round(p.y), w: p.w, h: p.h, owner: p.owner, color: p.color })),
      winner: this.winner, rw: this.roundWinner
    };
  }
}
