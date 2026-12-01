import { handleAuth, requireUser, json } from './auth.js';
import { ArenaRoom } from './room.js';
import { MatchMaker } from './matchmaker.js';

export { ArenaRoom, MatchMaker };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    // WebSocket 房间直连：/ws/CODE
    if (path.startsWith('/ws/')) {
      const code = path.slice(4).toUpperCase();
      const id = env.ROOM.idFromName('r-' + code);
      const room = env.ROOM.get(id);
      const target = 'https://room/' + path.slice(4) + url.search;
      const res = await room.fetch(target, request);
      // WebSocket 握手响应不能经过 CORS 包装，否则会丢失 webSocket 字段
      return res;
    }

    // 认证
    if (path.startsWith('/api/auth/')) {
      const res = await handleAuth(path, request, env);
      return addCors(res || json({ ok: false }, 404));
    }

    // 匹配器
    if (path.startsWith('/api/match/')) {
      const user = await requireUser(request, env);
      if (!user) return addCors(json({ ok: false, error: 'Please sign in first' }, 401));
      const sub = path.slice('/api/match/'.length);
      const mm = env.MATCH.idFromName('global');
      const stub = env.MATCH.get(mm);
      const target = 'https://match/' + sub;
      const init = { method: request.method, headers: { 'Content-Type': 'application/json' } };
      if (request.method === 'POST') {
        let body = {};
        try { body = await request.json(); } catch (e) {}
        body.id = user.id;
        if (!body.name) body.name = user.email.split('@')[0];
        init.body = JSON.stringify(body);
      }
      const res = await stub.fetch(target, init);
      return addCors(res);
    }

    // 战绩 / 排行榜
    if (path === '/api/stats' && request.method === 'GET') {
      const user = await requireUser(request, env);
      if (!user) return addCors(json({ ok: false, error: 'Please sign in first' }, 401));
      let s = await env.DB.prepare('SELECT wins,losses,rank_points,matches,last_played_at FROM arena_stats WHERE user_id=?').bind(user.id).first();
      if (!s) { await env.DB.prepare('INSERT OR IGNORE INTO arena_stats (user_id) VALUES (?)').bind(user.id).run(); s = { wins: 0, losses: 0, rank_points: 1000, matches: 0 }; }
      return addCors(json({ ok: true, stats: s }));
    }
    if (path === '/api/leaderboard' && request.method === 'GET') {
      const r = await env.DB.prepare('SELECT s.rank_points, s.wins, s.losses, u.email FROM arena_stats s JOIN users u ON u.id=s.user_id ORDER BY s.rank_points DESC LIMIT 20').all();
      return addCors(json({ ok: true, list: r.results || [] }));
    }

    // 静态资源：交给 ASSETS 绑定
    try {
      const res = await env.ASSETS.fetch(request);
      return res;
    } catch (e) {
      return addCors(json({ ok: false, error: 'Not found' }, 404));
    }
  }
};

function addCors(res) {
  const headers = new Headers(res.headers);
  for (const k in CORS) headers.set(k, CORS[k]);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
