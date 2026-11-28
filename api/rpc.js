'use strict';
// Vercel serverless function: ሁሉም የ frontend ጥያቄዎች በዚህ አንድ አድራሻ (/api/rpc) በኩል ያልፋሉ
const { handle } = require('../lib/app');

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
    if (Buffer.isBuffer(req.body)) return JSON.parse(req.body.toString('utf8') || '{}');
    return req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1e6) throw Object.assign(new Error('ጥያቄው በጣም ትልቅ ነው'), { status: 413 });
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

module.exports = async function (req, res) {
  const send = (status, data) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(data));
  };
  if (req.method !== 'POST') return send(405, { error: 'ዘዴው አይፈቀድም' });
  let payload;
  try { payload = await readBody(req); } catch (e) { return send(e.status || 400, { error: e.status === 413 ? e.message : 'የተሳሳተ ጥያቄ' }); }
  const auth = req.headers.authorization || '';
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
  const out = await handle({
    method: String(payload.method || 'GET').toUpperCase(),
    url: payload.url,
    body: payload.body,
    token: auth.startsWith('Bearer ') ? auth.slice(7) : '',
    ip,
  });
  return send(out.status, out.data);
};
