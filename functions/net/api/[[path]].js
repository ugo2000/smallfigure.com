// 反代联网对战 API 到已在线的 arena Worker（同源，绕开国内直连 workers.dev）
const UPSTREAM = 'https://wulin-arena.yujiangbiao2000.workers.dev';

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  // /net/api/... -> /api/...
  const rest = url.pathname.slice('/net'.length) + url.search;
  const headers = new Headers(request.headers);
  for (const h of ['host', 'accept-encoding', 'cf-connecting-ip', 'cf-ray', 'x-forwarded-for']) headers.delete(h);
  const init = { method: request.method, headers, redirect: 'manual' };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }
  const res = await fetch(UPSTREAM + rest, init);
  const out = new Headers(res.headers);
  for (const h of ['content-encoding', 'content-length', 'transfer-encoding']) out.delete(h);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}
