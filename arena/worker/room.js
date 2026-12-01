import { FightEngine } from '../shared/engine.js';
import { BTN, GROUND_Y } from '../shared/consts.js';

const TICK_MS = 1000 / 60;
const MAX_LAG = 12;            // 输入缓冲上限帧
const START_DELAY = 6;         // 双方输入起跑缓冲

export class ArenaRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sessions = new Map();  // ws -> { id, name, side, sendReady }
    this.engine = null;
    // Inputs are queued in arrival order and consumed once per server tick.
    // Indexing by client tick never worked: the client counter starts at socket
    // open, while the match tick starts only when both players are present.
    this.inputQueue = [[], []];
    this.lastInput = [0, 0];
    this.ack = [0, 0];          // 每端已确认执行到的 tick，用于丢包补帧
    this.code = null;
    this.meta = null;           // { p1:{id,name,char}, p2:{...}, mode }
    this.timer = null;
    this.started = false;
    this.finished = false;
    this.history = [];          // 最近快照，断线重连用
    this.botSide = -1;          // >=0 时该边由服务端 AI 操作
    this._bot = { seq: [], think: 0, style: Math.random(), open: 40, ph: '' };
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      this.handleSocket(pair[0], pair[1], url);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (path === '/config' && request.method === 'POST') {
      const body = await request.json();
      this.code = body.code;
      this.meta = body.meta;
      if (this.meta && this.meta.bot) this.botSide = 1;
      return Response.json({ ok: true });
    }
    if (path === '/state') return Response.json({ started: this.started, finished: this.finished, meta: this.meta });
    return Response.json({ ok: false }, 404);
  }

  broadcast(obj, except) {
    const s = JSON.stringify(obj);
    for (const [ws, c] of this.sessions) {
      if (ws === except) continue;
      try { ws.send(s); } catch (e) {}
    }
  }
  sendTo(ws, obj) { try { ws.send(JSON.stringify(obj)); } catch (e) {} }

  handleSocket(client, server, url) {
    server.accept();
    const token = url.searchParams.get('t') || '';
    const name = decodeURIComponent(url.searchParams.get('n') || 'Player');
    const sideParam = url.searchParams.get('s');
    // A third connection (duplicate tab / reconnect) must not join a live match.
    if (this.sessions.size >= 2 && !this.finished) {
      this.sendTo(server, { t: 'full' });
      try { server.close(); } catch (e) {}
      return;
    }
    const c = { id: token, name, side: sideParam === '0' || sideParam === '1' ? +sideParam : -1, ready: false, lastSeen: Date.now() };
    this.sessions.set(server, c);

    // Never allow both players on the same side, even if both claim side 0.
    const occupied = [...this.sessions.values()].filter(x => x !== c).map(x => x.side);
    if (c.side === -1 || occupied.includes(c.side)) c.side = occupied.includes(0) ? 1 : 0;

    server.addEventListener('message', ev => this.onMessage(server, c, ev.data));
    server.addEventListener('close', () => this.onClose(server, c));
    server.addEventListener('error', () => this.onClose(server, c));

    this.sendTo(server, { t: 'welcome', side: c.side, code: this.code, meta: this.meta });
    this.broadcast({ t: 'peer', name: c.name, side: c.side, count: this.sessions.size });

    if (this.botSide >= 0) { if (!this.started) this.beginMatch(); }
    else if (this.sessions.size === 2 && !this.started) this.beginMatch();
  }

  onMessage(ws, c, raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    c.lastSeen = Date.now();

    if (m.t === 'input') {
      if (!this.started || this.finished) return;
      const bits = m.b | 0;
      const q = this.inputQueue[c.side];
      if (!q) return;
      q.push(bits);
      if (q.length > MAX_LAG * 2) q.shift();
      return;
    }
    if (m.t === 'ack') { this.ack[c.side] = m.n | 0; return; }
    if (m.t === 'ready') {
      c.ready = true;
      if (m.char && this.meta) {
        if (!this.meta.p1) this.meta.p1 = {};
        if (!this.meta.p2) this.meta.p2 = {};
        (c.side === 0 ? this.meta.p1 : this.meta.p2).char = m.char;
      }
      this.broadcast({ t: 'ready', side: c.side, name: c.name, char: m.char });
      return;
    }
    if (m.t === 'chat') {
      this.broadcast({ t: 'chat', side: c.side, name: c.name, msg: String(m.msg || '').slice(0, 80) });
      return;
    }
    if (m.t === 'emoji') {
      this.broadcast({ t: 'emoji', side: c.side, emoji: String(m.emoji || '').slice(0, 8) });
      return;
    }
    if (m.t === 'rematch') {
      // Both fighters must still be present; otherwise the survivor fights a ghost.
      if (this.finished && (this.sessions.size >= 2 || this.botSide >= 0)) locationReload(this);
      else this.sendTo(ws, { t: 'rematchWait' });
      return;
    }
    if (m.t === 'ping') { this.sendTo(ws, { t: 'pong', at: m.at }); return; }
  }

  onClose(ws, c) {
    this.sessions.delete(ws);
    // 人机练习：玩家自己退出不算输，不写战绩
    if (this.botSide >= 0 && !this.finished && this.started) {
      this.finished = true;
      if (this.timer) clearTimeout(this.timer);
      this.broadcast({ t: 'over', winner: -1, rounds: [this.engine ? this.engine.p[0].wins : 0, this.engine ? this.engine.p[1].wins : 0] });
      return;
    }
    if (!this.finished && this.started && this.engine && (c.side === 0 || c.side === 1)) {
      // 断线判负
      const winner = 1 - c.side;
      if (this.engine.phase !== 'matchEnd') {
        this.engine.winner = winner;
        this.engine.phase = 'matchEnd';
        this.engine.phaseFrame = 0;
        this.engine.emit('roundEnd', { winner, reason: 'disconnect' });
      }
      this.finishMatch();
    }
    this.broadcast({ t: 'peer', count: this.sessions.size, left: true, side: c.side });
  }

  beginMatch() {
    if (this.started) return;
    this.started = true;
    const meta = this.meta || {};
    const c1 = (meta.p1 && meta.p1.char) || 'longying';
    const c2 = (meta.p2 && meta.p2.char) || 'tiesha';
    const seed = (Date.now() ^ (this.code ? this.code.charCodeAt(0) * 7919 : 1)) >>> 0;
    this.engine = new FightEngine(c1, c2, seed);
    this.tick = 0;
    // Drop inputs that accumulated while waiting for the opponent to arrive.
    this.inputQueue = [[], []]; this.lastInput = [0, 0];
    this.broadcast({ t: 'start', chars: [c1, c2], meta: this.meta });
    this.loop();
  }

  loop() {
    const self = this;
    this.timer = setTimeout(function tickLoop() {
      if (!self.engine || self.finished) return;
      // 一帧内部的异常绝不能让整个房间停摆：原来没有 try/catch，
      // 状态机里任意一次 throw 都会让 loop() 不再续约，双方画面就永久定格。
      try {
        self.stepOnce();
        self.tickErr = 0;
      } catch (err) {
        self.tickErr = (self.tickErr || 0) + 1;
        const msg = String((err && err.message) || err);
        console.error('tick error #' + self.tickErr + ':', msg, err && err.stack);
        // 前几次把错误回给客户端，方便线上直接看到是哪个环节炸的
        if (self.tickErr <= 3) self.broadcast({ t: 'err', msg, n: self.tick });
        // 连续炸太多说明状态机已经不可用，判平局收场，别让玩家对着静止画面
        if (self.tickErr > 20) { self.finishMatch(); return; }
      }
      if (!self.finished) self.loop();
    }, TICK_MS);
  }

  stepOnce() {
    const e = this.engine;
    const n = this.tick;
    // One queued input per tick. If a packet is missing, reuse the last one.
    for (let side = 0; side < 2; side++) {
      const q = this.inputQueue[side];
      if (q && q.length) this.lastInput[side] = q.shift();
    }
    if (this.botSide >= 0) this.lastInput[this.botSide] = this.botInput();
    e.step(this.lastInput[0], this.lastInput[1]);
    const evs = e.drainEvents();
    const snap = e.snapshot();
    this.broadcast({ t: 'frame', n, s: snap, ev: evs });
    this.tick++;
    if (e.phase === 'matchEnd' && e.phaseFrame > 120) this.finishMatch();
  }

  // ---------------- AI 陪练 ----------------
  // 服务端按 60Hz 生成输入位掩码，和真人输入走同一条管线，
  // 因此「击中/防御/受击」全部由真实判定决定，不存在读血作弊。
  botInput() {
    const e = this.engine;
    if (!e || e.phase !== 'fight') return 0;
    const b = this._bot;
    const me = e.p[this.botSide], foe = e.p[1 - this.botSide];

    // 每个回合开打后先站半秒，把「FIGHT!」这一拍让给玩家，
    // 否则开场就被贴身压制，人连一个完整指令都搓不出来。
    if (b.ph !== e.phase) {
      b.ph = e.phase;
      if (e.phase === 'fight') b.open = 40;
    }
    if (b.open > 0) { b.open--; b.seq.length = 0; return 0; }

    // 硬直中清空计划，避免恢复瞬间误触
    if (['hitstun', 'blockstun', 'knockdown', 'ko'].includes(me.state)) { b.seq.length = 0; return 0; }
    if (b.seq.length) {
      const cur = b.seq[0];
      if (--cur.n <= 0) b.seq.shift();
      return cur.b;
    }

    const r = () => e.rand();
    const d = Math.abs(foe.x - me.x);
    const toward = foe.x > me.x ? BTN.RIGHT : BTN.LEFT;
    const away = toward === BTN.RIGHT ? BTN.LEFT : BTN.RIGHT;
    const air = me.y < GROUND_Y - 4;
    const foeAir = foe.y < GROUND_Y - 4;
    const poke = d < 112;
    const push = (bits, n) => b.seq.push({ b: bits, n });
    // 8~21 帧（约 130~350ms）的空档。原来的 2~5 帧等于不停地压，
    // 玩家从头到尾都在受身硬直里，连一个 ↓↘→ 都搓不出来。拳皇的 AI 也是打一下就停。
    const gap = () => push(0, 8 + Math.floor(r() * 14));

    if (air) {
      push(toward, 3);
      push(r() < 0.5 ? BTN.HK : BTN.HP, 3);
      gap();
      return this.botNext();
    }

    // 挨打之后偶尔抢一个无敌技脱身
    if (foe.state === 'attack' && r() < 0.1 && me.meter >= 30 && d < 170) {
      push(BTN.DP, 2); gap(); return this.botNext();
    }

    // 防御：对手贴身起招或有飞行道具逼近
    const foeSwinging = foe.state === 'attack' && foe.moveFrame <= 6 && d < 190;
    const threat = e.projectiles.some(p => p.owner !== this.botSide &&
      Math.abs(p.x - me.x) < 240 && Math.sign(p.vx) === Math.sign(me.x - p.x));
    if ((foeSwinging || threat) && r() < 0.62) {
      push(away, threat && r() < 0.4 ? 6 : 10);
      if (r() < 0.25) { push(BTN.DOWN, 1); }
      gap();
      return this.botNext();
    }

    // 防空：对手跳过来就升龙
    if (foeAir && d < 150 && me.meter >= 30 && r() < 0.7) { push(BTN.DP, 2); gap(); return this.botNext(); }

    // 超必杀
    if (me.meter >= 100 && d < 150 && r() < 0.3) { push(BTN.SUP, 2); gap(); return this.botNext(); }

    // 必杀：中距离发波 / 突进
    if (me.meter >= 30 && d > 150 && r() < 0.28) { push(BTN.SP, 2); gap(); return this.botNext(); }
    if (me.meter >= 30 && poke && r() < 0.14) { push(BTN.SP, 2); gap(); return this.botNext(); }

    // 近身：轻拳起手接连段
    if (poke) {
      const roll = r();
      if (roll < 0.30) { push(BTN.LP, 1); push(0, 3); push(BTN.LK, 1); gap(); }
      else if (roll < 0.52) { push(BTN.HP, 1); gap(); }
      else if (roll < 0.70) { push(BTN.HK, 1); gap(); }
      else if (roll < 0.80) { push(BTN.DOWN, 2); push(BTN.HK, 1); gap(); }   // 扫堂腿
      else if (roll < 0.90) { push(away, 10); gap(); }                       // 拉开距离
      else { push(0, 12 + Math.floor(r() * 16)); }                           // 站着观察，把节奏交回玩家
      return this.botNext();
    }

    // 中远距离：前进压迫，偶尔跳入
    if (d > 120) {
      if (r() < 0.14) { push(BTN.UP, 2); push(toward, 10); gap(); }
      else { push(toward, 6 + Math.floor(r() * 10)); gap(); }
      return this.botNext();
    }

    push(toward, 4); gap();
    return this.botNext();
  }

  botNext() {
    const b = this._bot;
    const cur = b.seq[0];
    if (!cur) return 0;
    if (--cur.n <= 0) b.seq.shift();
    return cur.b;
  }

  async finishMatch() {
    if (this.finished) return;
    this.finished = true;
    if (this.timer) clearTimeout(this.timer);
    const e = this.engine;
    const winner = e ? e.winner : (this.sessions.size ? 0 : -1);
    this.broadcast({ t: 'over', winner, rounds: e ? [e.p[0].wins, e.p[1].wins] : [0, 0] });

    // 写战绩（best-effort，不阻断对局结束）
    try {
      const meta = this.meta || {};
      const p1 = meta.p1, p2 = meta.p2;
      if (p1 && p1.id && winner >= 0 && meta.bot) {
        // 人机对局：只结算真人一方
        const humanWon = winner === 0;
        await this.env.DB.prepare(humanWon
          ? 'UPDATE arena_stats SET wins=wins+1, matches=matches+1, rank_points=rank_points+8, last_played_at=datetime(\'now\'), updated_at=datetime(\'now\') WHERE user_id=?'
          : 'UPDATE arena_stats SET losses=losses+1, matches=matches+1, rank_points=MAX(0,rank_points-4), last_played_at=datetime(\'now\'), updated_at=datetime(\'now\') WHERE user_id=?')
          .bind(p1.id).run();
        await this.env.DB.prepare('INSERT INTO arena_matches (room_code,p1_id,p2_id,p1_char,p2_char,winner) VALUES (?,?,?,?,?,?)')
          .bind(this.code || '', p1.id, 'bot', p1.char || '', (p2 && p2.char) || '', humanWon ? 0 : 1).run();
      } else if (p1 && p1.id && p2 && p2.id && winner >= 0) {
        const w = winner === 0 ? p1.id : p2.id;
        const l = winner === 0 ? p2.id : p1.id;
        const pts = 16;
        await this.env.DB.prepare('UPDATE arena_stats SET wins=wins+1, matches=matches+1, rank_points=rank_points+?, last_played_at=datetime(\'now\'), updated_at=datetime(\'now\') WHERE user_id=?').bind(pts, w).run();
        await this.env.DB.prepare('UPDATE arena_stats SET losses=losses+1, matches=matches+1, rank_points=MAX(0,rank_points-10), last_played_at=datetime(\'now\'), updated_at=datetime(\'now\') WHERE user_id=?').bind(l).run();
        await this.env.DB.prepare('INSERT INTO arena_matches (room_code,p1_id,p2_id,p1_char,p2_char,winner) VALUES (?,?,?,?,?,?)')
          .bind(this.code || '', p1.id, p2.id, p1.char || '', p2.char || '', winner).run();
      }
    } catch (err) { /* 战绩写失败不影响对局 */ }
  }
}

function locationReload(room) {
  // 重开：重置引擎并广播
  room.finished = false;
  room.engine = new FightEngine(
    (room.meta && room.meta.p1 && room.meta.p1.char) || 'longying',
    (room.meta && room.meta.p2 && room.meta.p2.char) || 'tiesha',
    (Date.now() & 0xffffffff) >>> 0
  );
  room.tick = 0; room.inputQueue = [[], []]; room.lastInput = [0, 0]; room.history = [];
  for (const c of room.sessions.values()) c.ready = false;
  room.broadcast({ t: 'restart' });
  room.loop();
}
