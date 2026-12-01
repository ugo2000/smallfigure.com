// 全局匹配器：快速匹配队列 + 房间创建/加入 + AI 陪练。
// 单实例（idFromName('global')）保证队列与分配的原子性。
import { CHARACTERS } from '../shared/consts.js';

// 队列过期必须明显长于前端等待时长（45s），否则先等的一方会被静默踢出队列，
// 后到的人进来也配不上 —— 表现就是「双方都显示正在寻找对手，却永远匹配不上」。
const QUEUE_TTL = 120000;
const ASSIGN_TTL = 90000;    // 分配结果保留时长（客户端可能晚一点来取）
const ROOM_TTL = 20 * 60000;

export class MatchMaker {
  constructor(state, env) {
    this.state = state; this.env = env;
    this.queue = [];              // [{ id, name, char, tabId, ts }]
    this.rooms = new Map();       // code -> { id, meta, created }
    this.assign = new Map();      // userId -> { code, side, opponent, ts }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const p = url.pathname;
    this.prune();

    if (p === '/queue' && request.method === 'POST') {
      const body = await request.json();
      const player = { id: body.id, name: body.name, char: body.char, tabId: body.tabId || '', ts: Date.now() };

      // 同一账号在另一个窗口也在排队：明确告知，否则两边都会傻等（队列里同 id 会互相覆盖）。
      const dup = this.queue.find(x => x.id === player.id && x.tabId && player.tabId && x.tabId !== player.tabId);
      if (dup) {
        return Response.json({
          ok: false,
          error: 'This account is already searching in another window. Sign in with a different account to fight a friend.'
        });
      }

      // 上一轮比赛留下的分配要先清掉，否则会拿到已经废弃的房间号。
      const pending = this.assign.get(player.id);
      if (pending && Date.now() - pending.ts < ASSIGN_TTL && await this.roomAlive(pending.code)) {
        this.assign.delete(player.id);
        return Response.json({ ok: true, matched: true, code: pending.code, side: pending.side, opponent: pending.opponent });
      }
      this.assign.delete(player.id);

      this.queue = this.queue.filter(x => x.id !== player.id);
      const m = await this.pair(player);
      if (m) return Response.json({ ok: true, matched: true, ...m });

      this.queue.push(player);
      return Response.json({ ok: true, matched: false, queued: true, position: this.queue.length, wait: Math.floor(QUEUE_TTL / 1000) });
    }

    if (p === '/bot' && request.method === 'POST') {
      const body = await request.json();
      this.queue = this.queue.filter(x => x.id !== body.id);
      const pool = CHARACTERS.filter(c => c.id !== body.char);
      const pick = pool[Math.floor(Math.random() * pool.length)] || CHARACTERS[0];
      const code = this.genCode();
      const meta = {
        p1: { id: body.id, name: body.name, char: body.char },
        p2: { id: null, name: 'AI · ' + pick.en.split(' ')[0], char: pick.id, bot: true },
        mode: 'bot', bot: true
      };
      await this.makeRoom(code, meta);
      return Response.json({
        ok: true, matched: true, code, side: 0, bot: true,
        opponent: { id: null, name: meta.p2.name, char: pick.id, bot: true }
      });
    }

    if (p === '/result' && request.method === 'POST') {
      const body = await request.json();
      const me = { id: body.id, name: body.name || 'Fighter', char: body.char || 'longying', tabId: body.tabId || '' };

      const a = this.assign.get(body.id);
      if (a) {
        this.assign.delete(body.id);
        if (await this.roomAlive(a.code)) {
          return Response.json({ ok: true, matched: true, code: a.code, side: a.side, opponent: a.opponent });
        }
        // 房间已经不可用：落到下面重新排队。
      }

      // 心跳 + 自愈：只要还在页面上轮询，就必须保证自己真的在队列里。
      // 这样可以扛住标签页被浏览器节流、或任何把等待者挤掉的路径。
      const mine = this.queue.find(x => x.id === me.id);
      if (mine) mine.ts = Date.now();
      else this.queue.push({ ...me, ts: Date.now() });

      const m = await this.pair(me);
      if (m) return Response.json({ ok: true, matched: true, ...m });

      const pos = this.queue.findIndex(x => x.id === me.id);
      return Response.json({ ok: true, matched: false, queued: pos >= 0, position: pos + 1 });
    }

    if (p === '/cancel' && request.method === 'POST') {
      const body = await request.json();
      this.queue = this.queue.filter(x => x.id !== body.id);
      this.assign.delete(body.id);
      return Response.json({ ok: true });
    }

    if (p === '/create' && request.method === 'POST') {
      const body = await request.json();
      this.queue = this.queue.filter(x => x.id !== body.id);
      this.assign.delete(body.id);
      const code = this.genCode();
      const meta = { p1: { id: body.id, name: body.name, char: body.char }, p2: null, mode: 'custom' };
      await this.makeRoom(code, meta);
      return Response.json({ ok: true, code, side: 0 });
    }

    if (p === '/wait' && request.method === 'POST') {
      const body = await request.json();
      const code = String(body.code || '').toUpperCase();
      const rec = this.rooms.get(code);
      if (!rec) return Response.json({ ok: false, error: 'Room not found' });
      if (rec.meta.p2) return Response.json({ ok: true, joined: true, opponent: rec.meta.p2 });
      return Response.json({ ok: true, joined: false });
    }

    if (p === '/join' && request.method === 'POST') {
      const body = await request.json();
      const code = String(body.code || '').trim().toUpperCase();
      const rec = this.rooms.get(code);
      if (!rec) return Response.json({ ok: false, error: 'Room not found or expired' });
      if (rec.meta.p1 && rec.meta.p1.id === body.id) return Response.json({ ok: false, error: 'You cannot join your own room' });
      if (rec.meta.bot) return Response.json({ ok: false, error: 'Room is full' });
      if (rec.meta.p2 && rec.meta.p2.id !== body.id) return Response.json({ ok: false, error: 'Room is full' });
      const meta = rec.meta;
      meta.p2 = { id: body.id, name: body.name, char: body.char };
      await this.pushConfig(code, meta);
      return Response.json({ ok: true, code, side: 1, opponent: meta.p1 });
    }

    if (p === '/close' && request.method === 'POST') {
      const body = await request.json();
      const code = String(body.code || '').toUpperCase();
      const rec = this.rooms.get(code);
      if (rec && rec.meta.p1 && rec.meta.p1.id === body.id) {
        this.rooms.delete(code);
        this.assign.delete(body.id);
      }
      return Response.json({ ok: true });
    }

    if (p === '/poll' && request.method === 'POST') {
      const body = await request.json();
      const idx = this.queue.findIndex(x => x.id === body.id);
      return Response.json({ ok: true, queued: idx >= 0, position: idx + 1 });
    }

    if (p === '/stats' && request.method === 'GET') {
      return Response.json({ ok: true, queue: this.queue.length, rooms: this.rooms.size });
    }
    return Response.json({ ok: false });
  }

  // 从队列里挑一个真人跟 player 配对；成功返回 player 这一侧的连接信息。
  // /queue（后到方）和 /result（先等方轮询）都会调用它，
  // 所以无论谁先点、谁后点，只要两人同时在队列里就一定能配上。
  async pair(player) {
    const idx = this.queue.findIndex(x => x.id !== player.id && Date.now() - x.ts < QUEUE_TTL);
    if (idx < 0) return null;
    const other = this.queue.splice(idx, 1)[0];
    this.queue = this.queue.filter(x => x.id !== player.id);

    const code = this.genCode();
    const meta = {
      p1: { id: other.id, name: other.name, char: other.char },
      p2: { id: player.id, name: player.name, char: player.char },
      mode: 'quick'
    };
    await this.makeRoom(code, meta);
    // 先排队的一方通过 /result 领取，后到的一方直接拿到返回。
    this.assign.set(other.id, { code, side: 0, opponent: meta.p2, ts: Date.now() });
    return { code, side: 1, opponent: meta.p1 };
  }

  prune() {
    const now = Date.now();
    this.queue = this.queue.filter(x => now - x.ts < QUEUE_TTL);
    for (const [id, a] of this.assign) if (now - a.ts > ASSIGN_TTL) this.assign.delete(id);
    for (const [code, r] of this.rooms) if (now - r.created > ROOM_TTL) this.rooms.delete(code);
  }

  roomStub(code) {
    return this.env.ROOM.get(this.env.ROOM.idFromName('r-' + code));
  }

  async pushConfig(code, meta) {
    await this.roomStub(code).fetch('https://room/config', { method: 'POST', body: JSON.stringify({ code, meta }) });
  }

  async makeRoom(code, meta) {
    await this.pushConfig(code, meta);
    this.rooms.set(code, { created: Date.now(), meta });
  }

  // 房间是否还能打：已被终局标记的房间不应再分配出去。
  async roomAlive(code) {
    const rec = this.rooms.get(code);
    if (!rec) return false;
    try {
      const res = await this.roomStub(code).fetch('https://room/state');
      const s = await res.json();
      return !s.finished;
    } catch (e) {
      return false;
    }
  }

  genCode() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)];
    return this.rooms.has(s) ? this.genCode() : s;
  }
}
