// ============================================================================
// سيرفر تطوير محلي: يقدّم الموقع الثابت + دوال api/ كما تعمل على Vercel
// ----------------------------------------------------------------------------
// للتطوير فقط. التشغيل:
//   PREDICT_LOCAL_STORE=/tmp/predict-store.json node tools/dev-server.mjs
// ثم افتح http://localhost:4173/
// ============================================================================

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 4173);
if (!process.env.PREDICT_LOCAL_STORE) process.env.PREDICT_LOCAL_STORE = '/tmp/predict-store.json';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

const handlers = {
  '/api/predict': (await import('../api/predict.js')).default,
  '/api/live': (await import('../api/live.js')).default,
  '/api/news': (await import('../api/news.js')).default
};

function shimRes(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const handler = handlers[url.pathname];

  if (handler) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks).toString('utf8') : '';
    req.query = Object.fromEntries(url.searchParams.entries());
    req.body = body ? JSON.parse(body) : {};
    shimRes(res);
    try {
      await handler(req, res);
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: 'server', detail: String(err) }));
    }
    return;
  }

  let file = path.join(ROOT, decodeURIComponent(url.pathname));
  if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
  try {
    const s = await stat(file);
    if (s.isDirectory()) file = path.join(file, 'index.html');
    const data = await readFile(file);
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  } catch {
    res.statusCode = 404;
    const notFound = await readFile(path.join(ROOT, '404.html')).catch(() => Buffer.from('404'));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(notFound);
  }
});

server.listen(PORT, () => console.log(`dev server: http://localhost:${PORT}`));
