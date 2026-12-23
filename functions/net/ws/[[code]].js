// WebSocket 反代：浏览器只连 smallfigure.com，边缘侧桥接到 arena Worker 的 DO 房间
const UPSTREAM = 'https://wulin-arena.yujiangbiao2000.workers.dev';

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  // /net/ws/CODE?... -> /ws/CODE?...
  const rest = url.pathname.slice('/net'.length) + url.search;
  const upHeaders = new Headers();
  upHeaders.set('Upgrade', 'websocket');
  let upRes;
  try {
    upRes = await fetch(UPSTREAM + rest, { headers: upHeaders });
  } catch (e) {
    return new Response('WebSocket upstream error: ' + e.message, { status: 502 });
  }
  const upWs = upRes.webSocket;
  if (!upWs) return new Response('WebSocket upstream handshake failed: ' + upRes.status, { status: 502 });

  const [client, server] = Object.values(new WebSocketPair());
  server.accept({ allowHalfOpen: true });
  upWs.accept({ allowHalfOpen: true });

  const relay = (from, to) => {
    from.addEventListener('message', (e) => {
      try { to.send(e.data); } catch (_) {}
    });
    from.addEventListener('close', (e) => {
      try {
        if (e.code >= 1000 && e.code < 5000 && ![1004, 1005, 1006, 1015].includes(e.code)) {
          to.close(e.code, e.reason || '');
        } else {
          to.close();
        }
      } catch (_) {}
    });
    from.addEventListener('error', () => {
      try { to.close(); } catch (_) {}
    });
  };
  relay(server, upWs);
  relay(upWs, server);

  return new Response(null, { status: 101, webSocket: client });
}
