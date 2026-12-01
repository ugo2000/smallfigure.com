// 匹配器纯逻辑回归：双人配对、心跳续期、掉队自愈、同账号双窗口、过期队列
// 用法：node tools/test_matchmaker.mjs
import { MatchMaker } from '../worker/matchmaker.js';

const results = [];
const ok = (n, c, e) => { results.push({ n, pass: !!c }); console.log((c ? 'PASS ' : 'FAIL ') + n + (e !== undefined ? ' :: ' + e : '')); };

// 极简 DO mock：只实现 /config 与 /state
function mkEnv() {
  const rooms = new Map();
  const roomState = new Map();
  const env = {
    ROOM: {
      idFromName: name => name,
      get: id => ({
        fetch: async (url, init) => {
          const p = new URL(url).pathname;
          if (p === '/config') {
            const body = JSON.parse(init.body);
            rooms.set(id, body.meta);
            return Response.json({ ok: true });
          }
          if (p === '/state') return Response.json({ started: false, finished: roomState.get(id) === true });
          return Response.json({ ok: false }, { status: 404 });
        }
      })
    }
  };
  return { env, rooms, roomState };
}

function mk() {
  const { env, rooms, roomState } = mkEnv();
  const mm = new MatchMaker({}, env);
  const call = async (path, body) => {
    const res = await mm.fetch(new Request('https://match' + path, { method: 'POST', body: JSON.stringify(body) }));
    return res.json();
  };
  return { mm, call, rooms, roomState };
}

const A = { id: 1, name: 'alice', char: 'longying', tabId: 'tab-a' };
const B = { id: 2, name: 'bob', char: 'tiesha', tabId: 'tab-b' };

// 1. 两人先后排队必须配上（后到方直接拿到，先到方轮询领取）
{
  const { call } = mk();
  const qa = await call('/queue', A);
  ok('先排队的一方进入队列', qa.ok && qa.matched === false && qa.position === 1, JSON.stringify(qa));
  const qb = await call('/queue', B);
  ok('后到的一方立刻配对成功', qb.ok && qb.matched === true && qb.side === 1, JSON.stringify(qb));
  const ra = await call('/result', A);
  ok('先等的一方轮询领到同一房间', ra.matched === true && ra.code === qb.code && ra.side === 0,
    `A=${JSON.stringify(ra)} Bcode=${qb.code}`);
}

// 2. 轮询会续期（这是「先等的人不会被踢出队列」的关键）
{
  const { mm, call } = mk();
  await call('/queue', A);
  mm.queue[0].ts = Date.now() - 110000;      // 逼近 TTL 但还没过期
  await call('/result', A);
  ok('轮询刷新队列时间戳（心跳续期）', Date.now() - mm.queue[0].ts < 2000, `age=${Date.now() - mm.queue[0].ts}ms`);
}

// 3. 真的掉队了（栈被清空 / 状态回收）也要能自愈回队，并接受后来者配对
{
  const { mm, call } = mk();
  await call('/queue', A);
  mm.queue = [];                              // 模拟任何把等待者挤掉的路径
  const r1 = await call('/result', A);
  ok('掉队后轮询自动重新入队', r1.queued === true, JSON.stringify(r1));
  const qb = await call('/queue', B);
  ok('自愈之后再来的对手能配上', qb.matched === true, JSON.stringify(qb));
  const ra = await call('/result', A);
  ok('先等的一方仍能领到房间', ra.matched === true && ra.code === qb.code, JSON.stringify(ra));
}

// 4. 先等的一方在超过旧 TTL(30s) 后仍必须留在队列里
{
  const { mm, call } = mk();
  await call('/queue', A);
  mm.queue[0].ts = Date.now() - 40000;        // 超过旧的 30s TTL，但新 TTL 内
  const qb = await call('/queue', B);
  ok('等了 40 秒的一方仍可被配上', qb.matched === true, JSON.stringify(qb));
}

// 5. 同一账号在另一个窗口排队：给出明确提示，而不是两边傻等
{
  const { call } = mk();
  const d1 = await call('/queue', { id: 9, name: 'solo', char: 'longying', tabId: 'win-1' });
  ok('第一个窗口正常排队', d1.ok === true && d1.matched === false, JSON.stringify(d1));
  const d2 = await call('/queue', { id: 9, name: 'solo', char: 'longying', tabId: 'win-2' });
  ok('同账号第二个窗口被明确拒绝并说明原因', d2.ok === false && /another window/i.test(d2.error || ''), JSON.stringify(d2));
}

// 6. 已终局的房间不能再分配出去
{
  const { call, rooms, roomState } = mk();
  const qa = await call('/queue', A);
  const qb = await call('/queue', B);
  for (const [id] of rooms) roomState.set(id, true);   // 房间打完
  const again = await call('/result', A);
  ok('终局房间不会被再次领取', again.matched !== true, JSON.stringify(again));
  ok('拿不到房间的人会回到队列', again.queued === true, JSON.stringify(again));
  void qa; void qb;
}

// 7. 过期的队列条目不会被拉来配对
{
  const { mm, call } = mk();
  mm.queue.push({ id: 77, name: 'ghost', char: 'longying', tabId: 'g', ts: Date.now() - 300000 });
  const q = await call('/queue', { id: 78, name: 'newbie', char: 'longying', tabId: 't78' });
  ok('超过 TTL 的队列条目不会被配对', q.matched === false, JSON.stringify(q));
}

const pass = results.filter(r => r.pass).length;
console.log(`\n===== ${pass}/${results.length} PASS =====`);
process.exit(pass === results.length ? 0 : 1);
