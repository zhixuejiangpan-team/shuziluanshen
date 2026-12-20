/* 智行江畔数字孪生独立版：零依赖静态预览服务器，不含业务 API。 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary'
};

function parseCli(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--host' || arg === '--port') {
      const key = arg.slice(2), value = argv[++i];
      if (!value) throw new Error(arg + ' 缺少参数值');
      out[key] = value;
    } else if (arg.startsWith('--host=') || arg.startsWith('--port=')) {
      const at = arg.indexOf('=');
      out[arg.slice(2, at)] = arg.slice(at + 1);
    }
  }
  return out;
}
function normalizePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须是 1～65535 的整数');
  return port;
}
function send(res, status, body, headers) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}
function resolveStatic(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch (_) { return null; }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  if (decoded === '/') decoded = '/index.html';
  if (decoded !== '/index.html' && !decoded.startsWith('/css/') && !decoded.startsWith('/js/') && !decoded.startsWith('/assets/')) return null;
  const file = path.resolve(ROOT, '.' + decoded);
  const allowed = file === path.join(ROOT, 'index.html') ||
    file.startsWith(path.join(ROOT, 'css') + path.sep) ||
    file.startsWith(path.join(ROOT, 'js') + path.sep) ||
    file.startsWith(path.join(ROOT, 'assets') + path.sep);
  return allowed ? file : null;
}

const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return send(res, 405, 'Method Not Allowed');
  }
  let pathname;
  try { pathname = new URL(req.url, 'http://localhost').pathname; }
  catch (_) { return send(res, 400, 'Bad Request'); }
  if (pathname === '/health') {
    const body = JSON.stringify({ ok: true, mode: 'static' });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  const file = resolveStatic(pathname);
  if (!file) return send(res, 404, 'Not Found');
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) return send(res, 404, 'Not Found');
    const type = MIME[path.extname(file).toLowerCase()];
    if (!type) return send(res, 404, 'Not Found');
    res.writeHead(200, {
      'Content-Type': type, 'Content-Length': stat.size,
      'Cache-Control': file.endsWith('.glb') ? 'public, max-age=3600' : 'no-cache'
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(file);
    stream.on('error', () => { if (!res.headersSent) send(res, 500, 'Internal Server Error'); else res.destroy(); });
    stream.pipe(res);
  });
});

function start(port, host, callback) {
  const cli = parseCli(process.argv.slice(2));
  const selectedPort = port !== undefined ? port : cli.port !== undefined ? cli.port : (process.env.PORT || 7100);
  const selectedHost = host || cli.host || process.env.HOST || '127.0.0.1';
  return server.listen(normalizePort(selectedPort), selectedHost, () => {
    console.log(`[智行江畔数字孪生] 静态预览：http://${selectedHost}:${server.address().port}/`);
    if (callback) callback();
  });
}
if (require.main === module) start();
module.exports = { server, start, parseCli, normalizePort, resolveStatic };
