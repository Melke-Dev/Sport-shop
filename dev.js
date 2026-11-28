'use strict';
/**
 * በራስ ኮምፒውተር ላይ ለመሞከር (Vercel አያስፈልግም):
 *   node dev.js            → http://localhost:3000   (ዳታ በ dev-data.db ፋይል ውስጥ)
 * እውነተኛውን Turso ዳታቤዝ ለመሞከር: TURSO_DATABASE_URL እና TURSO_AUTH_TOKEN ያስቀምጡ እና LOCAL_DB አያስቀምጡ።
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

if (!process.env.TURSO_DATABASE_URL && !process.env.LOCAL_DB) process.env.LOCAL_DB = path.join(__dirname, 'dev-data.db');
if (!process.env.AUTH_SECRET) process.env.AUTH_SECRET = 'dev-only-secret-change-me-please';

const rpc = require('./api/rpc.js');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8' };
const STATIC = new Set(['index.html', 'css', 'js']);
const PORT = Number(process.env.PORT) || 3000;

const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/api/rpc') return rpc(req, res);
  const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
  const file = path.join(__dirname, rel);
  if (!STATIC.has(rel.split('/')[0]) || !file.startsWith(__dirname + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

if (require.main === module) server.listen(PORT, () => console.log(`http://localhost:${PORT}`));
module.exports = { server };
