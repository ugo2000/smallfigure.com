// 快速匹配链路诊断：两个真实账号进队列，看能否配上
const BASE = process.argv[2] || 'https://wulin-arena.yujiangbiao2000.workers.dev';
const { ProxyAgent, setGlobalDispatcher } = (() => { try { return require('undici'); } catch (e) { return {}; } })();
if (ProxyAgent) setGlobalDispatcher(new ProxyAgent('http://127.0.0.1:7897'));

const stamp = Date.now().toString(36);
async function reg(tag) {
  const email = `qa_${stamp}_${tag}@example.com`;
  const r = await fetch(BASE + '/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Passw0rd!23' })
  });
  const body = await r.text();
  const ck = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).join('; ');
  return { email, cookie: ck, status: r.status, body: body.slice(0, 120) };
}
async function call(a, path, payload) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: a.cookie },
    body: JSON.stringify(payload || {})
  });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
}
(async () => {
  const A = await reg('a'), B = await reg('b');
  console.log('A register', A.status, A.cookie ? 'cookie ok' : 'NO COOKIE', A.status !== 200 ? A.body : '');
  console.log('B register', B.status, B.cookie ? 'cookie ok' : 'NO COOKIE', B.status !== 200 ? B.body : '');
  if (!A.cookie || !B.cookie) process.exit(1);

  const qa = await call(A, '/api/match/queue', { char: 'longying' });
  console.log('A queue ->', JSON.stringify(qa.j));
  const qb = await call(B, '/api/match/queue', { char: 'tiesha' });
  console.log('B queue ->', JSON.stringify(qb.j));
  // A 轮询结果
  let ra = null;
  for (let i = 0; i < 8; i++) {
    ra = await call(A, '/api/match/result', {});
    if (ra.j && ra.j.matched) break;
    await new Promise(r => setTimeout(r, 400));
  }
  console.log('A result ->', JSON.stringify(ra.j));

  // 模拟再来一局：B 再次排队，检查是否拿到陈旧房间号
  const qa2 = await call(A, '/api/match/cancel', {});
  const qb2 = await call(B, '/api/match/cancel', {});
  const qb3 = await call(B, '/api/match/queue', { char: 'tiesha' });
  console.log('B requeue (fresh queue) ->', JSON.stringify(qb3.j));
  await call(B, '/api/match/cancel', {});
})().catch(e => { console.log('ERR', String(e).slice(0, 300)); process.exit(1); });
