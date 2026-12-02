// 本地静态服务器：给 Playwright 探针用
const http = require('http'), fs = require('fs'), p = require('path');
const root = 'D:/WB/smallfigure.com/arena/public';
const types = {
  '.html': 'text/html;charset=utf-8', '.js': 'text/javascript;charset=utf-8',
  '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.json': 'application/json', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg'
};
http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/') u = '/index.html';
  const f = p.join(root, u);
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'Content-Type': types[p.extname(f)] || 'application/octet-stream' });
    res.end(d);
  });
}).listen(8899, '127.0.0.1', () => console.log('arena static server on 8899'));
