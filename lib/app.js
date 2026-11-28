'use strict';
/**
 * የስፖርት ሱቅ — የ backend ሎጂክ (Vercel function ውስጥ ይሰራል, ዳታ በ Turso ዳታቤዝ ውስጥ ይቀመጣል)
 */
const crypto = require('crypto');
const { getDb } = require('./db');

const PAYMENT_METHODS = ['cash', 'telebirr', 'bank'];
const DAY_MS = 86400000;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const TZ_OFFSET_MIN = process.env.TZ_OFFSET_MIN !== undefined ? Number(process.env.TZ_OFFSET_MIN) : 180; // ኢትዮጵያ UTC+3
const DEFAULT_SHOP = 'የስፖርት ትጥቅ ሱቅ';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);

// ---------------------------------------------------------------- ቀን/ሰዓት (በሱቁ የሰዓት ዞን)
const pad = (n) => String(n).padStart(2, '0');
function localParts(ms) {
  const d = new Date(ms + TZ_OFFSET_MIN * 60000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}
function localDateStr(ms) {
  const p = localParts(ms);
  return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
}
const localStartMs = (y, m, d) => Date.UTC(y, m, d) - TZ_OFFSET_MIN * 60000;
function parseDateStr(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return null;
  const y = +m[1], mo = +m[2] - 1, d = +m[3];
  const t = new Date(Date.UTC(y, mo, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo || t.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

// ---------------------------------------------------------------- ዳታቤዝ schema
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS users (
     id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE, role TEXT NOT NULL,
     salt TEXT NOT NULL, hash TEXT NOT NULL, pv INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
     is_main INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS products (
     id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, variant TEXT NOT NULL DEFAULT '', category TEXT NOT NULL,
     sku TEXT NOT NULL DEFAULT '', price REAL NOT NULL, cost REAL NOT NULL, stock INTEGER NOT NULL DEFAULT 0,
     min_stock INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sales (
     id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_no TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL, created TEXT NOT NULL,
     seller_id INTEGER NOT NULL, seller_name TEXT NOT NULL, subtotal REAL NOT NULL, discount REAL NOT NULL, total REAL NOT NULL,
     payment_method TEXT NOT NULL, voided INTEGER NOT NULL DEFAULT 0, voided_at TEXT, voided_by_name TEXT, void_reason TEXT)`,
  'CREATE INDEX IF NOT EXISTS idx_sales_ts ON sales(ts)',
  `CREATE TABLE IF NOT EXISTS sale_items (
     id INTEGER PRIMARY KEY AUTOINCREMENT, sale_id INTEGER NOT NULL, product_id INTEGER NOT NULL, name TEXT NOT NULL,
     variant TEXT NOT NULL DEFAULT '', category TEXT NOT NULL, qty INTEGER NOT NULL, price REAL NOT NULL, cost REAL NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS idx_items_sale ON sale_items(sale_id)',
  `CREATE TABLE IF NOT EXISTS stock_logs (
     id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, product_name TEXT NOT NULL, delta INTEGER NOT NULL,
     balance INTEGER NOT NULL, reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', ref INTEGER, by_id INTEGER NOT NULL,
     by_name TEXT NOT NULL, created TEXT NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS idx_logs_product ON stock_logs(product_id)',
  'CREATE TABLE IF NOT EXISTS login_attempts (akey TEXT PRIMARY KEY, fails INTEGER NOT NULL, first_ts INTEGER NOT NULL, until_ts INTEGER NOT NULL)',
];
let schemaReady = null;
function ensureSchema(db) {
  if (!schemaReady) schemaReady = db.batch(SCHEMA.map((sql) => ({ sql }))).catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}

// ---------------------------------------------------------------- ደህንነት
function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new HttpError(500, 'AUTH_SECRET አልተቀመጠም — በ Vercel Environment Variables ውስጥ ቢያንስ 16 ፊደል ያለው ረጅም ሚስጥራዊ ቃል ያስገቡ');
  return s;
}
const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: (await scrypt(pw, salt)).toString('hex') };
}
async function verifyPassword(pw, user) {
  const a = await scrypt(pw, user.salt);
  const b = Buffer.from(user.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function signToken(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', secret()).update(body).digest('base64url')}`;
}
function verifyToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}
const issueToken = (u) => signToken({ uid: u.id, pv: u.pv || 0, exp: Date.now() + TOKEN_TTL_MS });
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------------------------------------------------------------- ማረጋገጫ (validation)
function reqStr(v, label, { min = 1, max = 100 } = {}) {
  if (typeof v !== 'string') throw bad(`${label} ያስፈልጋል`);
  const s = v.trim();
  if (s.length < min || s.length > max) throw bad(`${label} ከ${min} እስከ ${max} ፊደል መሆን አለበት`);
  return s;
}
function optStr(v, label, max = 100) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') throw bad(`${label} የተሳሳተ ነው`);
  const s = v.trim();
  if (s.length > max) throw bad(`${label} ከ${max} ፊደል መብለጥ አይችልም`);
  return s;
}
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
function money(v, label) {
  if (v === '' || v === null || v === undefined) throw bad(`${label} ያስፈልጋል`);
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1e9) throw bad(`${label} ትክክለኛ ቁጥር መሆን አለበት`);
  return round2(n);
}
function intNum(v, label, min = 0, max = 1e7) {
  if (v === '' || v === null || v === undefined) throw bad(`${label} ያስፈልጋል`);
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${label} ትክክለኛ ሙሉ ቁጥር መሆን አለበት`);
  return n;
}
function validUsername(v) {
  const s = reqStr(v, 'የተጠቃሚ ስም', { min: 3, max: 30 }).toLowerCase();
  if (!/^[a-z0-9._-]+$/.test(s)) throw bad('የተጠቃሚ ስም እንግሊዝኛ ፊደል፣ ቁጥር እና . _ - ብቻ መያዝ አለበት');
  return s;
}
function validPassword(v) {
  if (typeof v !== 'string' || v.length < 6 || v.length > 100) throw bad('የይለፍ ቃል ቢያንስ 6 ፊደል/ቁጥር መሆን አለበት');
  return v;
}

// ---------------------------------------------------------------- ረድፍ → ነገር
const userRow = (r) => r && ({
  id: r.id, name: r.name, username: r.username, role: r.role, salt: r.salt, hash: r.hash,
  pv: r.pv, active: !!r.active, isMain: !!r.is_main, createdAt: r.created_at,
});
const publicUser = (u) => ({ id: u.id, name: u.name, username: u.username, role: u.role, active: u.active, isMain: u.isMain, createdAt: u.createdAt });
const productRow = (r) => r && ({
  id: r.id, name: r.name, variant: r.variant, category: r.category, sku: r.sku, price: r.price, cost: r.cost,
  stock: r.stock, minStock: r.min_stock, active: !!r.active,
});
function productView(p, isOwner) {
  const v = { id: p.id, name: p.name, variant: p.variant, category: p.category, sku: p.sku, price: p.price, stock: p.stock, minStock: p.minStock, active: p.active };
  if (isOwner) v.cost = p.cost;
  return v;
}
const saleRow = (r) => ({
  id: r.id, receiptNo: r.receipt_no, ts: r.ts, date: new Date(r.ts).toISOString(), sellerId: r.seller_id, sellerName: r.seller_name,
  subtotal: r.subtotal, discount: r.discount, total: r.total, paymentMethod: r.payment_method, voided: !!r.voided,
  voidedAt: r.voided_at, voidedByName: r.voided_by_name, voidReason: r.void_reason, items: [],
});
const saleCost = (s) => s.items.reduce((a, i) => a + i.cost * i.qty, 0);
function saleView(s, isOwner) {
  const out = {
    id: s.id, receiptNo: s.receiptNo, date: s.date, sellerId: s.sellerId, sellerName: s.sellerName,
    items: s.items.map((i) => ({ productId: i.productId, name: i.name, variant: i.variant, category: i.category, qty: i.qty, price: i.price, ...(isOwner ? { cost: i.cost } : {}) })),
    subtotal: s.subtotal, discount: s.discount, total: s.total, paymentMethod: s.paymentMethod, voided: s.voided,
  };
  if (isOwner) {
    out.profit = round2(s.total - saleCost(s));
    if (s.voided) { out.voidedAt = s.voidedAt; out.voidedByName = s.voidedByName; out.voidReason = s.voidReason; }
  }
  return out;
}

// ---------------------------------------------------------------- የዳታ መጫኛዎች
async function getUserById(db, id) {
  return userRow((await db.execute('SELECT * FROM users WHERE id = ?', [id])).rows[0]);
}
async function getProduct(db, id) {
  return productRow((await db.execute('SELECT * FROM products WHERE id = ?', [id])).rows[0]);
}
async function shopName(db) {
  const r = (await db.execute("SELECT v FROM settings WHERE k = 'shopName'")).rows[0];
  return r ? r.v : DEFAULT_SHOP;
}
async function loadSales(db, where, args, { order = 'ts DESC, id DESC', limit = null } = {}) {
  const lim = limit ? ` LIMIT ${Number(limit)}` : '';
  const sales = (await db.execute(`SELECT * FROM sales WHERE ${where} ORDER BY ${order}${lim}`, args)).rows.map(saleRow);
  if (!sales.length) return sales;
  const map = new Map(sales.map((s) => [s.id, s]));
  const items = await db.execute(`SELECT * FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE ${where} ORDER BY ${order}${lim}) ORDER BY id`, args);
  for (const it of items.rows) {
    const s = map.get(it.sale_id);
    if (s) s.items.push({ productId: it.product_id, name: it.name, variant: it.variant, category: it.category, qty: it.qty, price: it.price, cost: it.cost });
  }
  return sales;
}
async function logStock(tx, p, delta, balance, reason, user, note, ref) {
  await tx.execute(
    'INSERT INTO stock_logs (product_id, product_name, delta, balance, reason, note, ref, by_id, by_name, created) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [p.id, p.name + (p.variant ? ' ' + p.variant : ''), delta, balance, reason, note || '', ref || null, user.id, user.name, new Date().toISOString()],
  );
}

// ---------------------------------------------------------------- ሪፖርት
function periodRange(period, dateStr) {
  const parsed = parseDateStr(dateStr);
  const { y, m, d } = parsed || localParts(Date.now());
  switch (period) {
    case 'daily': return { start: localStartMs(y, m, d), end: localStartMs(y, m, d + 1) };
    case 'weekly': {
      const back = (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7; // ሰኞ - እሁድ
      return { start: localStartMs(y, m, d - back), end: localStartMs(y, m, d - back + 7) };
    }
    case 'monthly': return { start: localStartMs(y, m, 1), end: localStartMs(y, m + 1, 1) };
    case 'yearly': return { start: localStartMs(y, 0, 1), end: localStartMs(y + 1, 0, 1) };
    default: throw bad('የተሳሳተ የሪፖርት ዓይነት');
  }
}
function makeSeries(period, start, end) {
  const blank = (label) => ({ label, revenue: 0, profit: 0, count: 0 });
  if (period === 'daily') return Array.from({ length: 24 }, (_, i) => blank(`${pad(i)}:00`));
  if (period === 'yearly') return Array.from({ length: 12 }, (_, i) => blank(String(i + 1)));
  const days = Math.round((end - start) / DAY_MS);
  return Array.from({ length: days }, (_, i) => blank(period === 'weekly' ? localDateStr(start + i * DAY_MS) : String(i + 1)));
}
function bucketIndex(period, ts, start) {
  if (period === 'daily') return Math.floor((ts - start) / 3600000);
  if (period === 'yearly') return localParts(ts).m;
  return Math.floor((ts - start) / DAY_MS);
}
function summarize(period, start, end, sales) {
  const inRange = sales.filter((s) => s.ts >= start && s.ts < end);
  const valid = inRange.filter((s) => !s.voided);
  const voided = inRange.filter((s) => s.voided);
  const series = makeSeries(period, start, end);
  const prod = new Map(), seller = new Map(), cat = new Map(), pay = new Map();
  const sum = { revenue: 0, discount: 0, cost: 0, profit: 0, count: valid.length, itemsSold: 0 };
  const bump = (map, key, init, fn) => { if (!map.has(key)) map.set(key, init()); fn(map.get(key)); };
  for (const s of valid) {
    const cost = saleCost(s);
    const profit = s.total - cost;
    sum.revenue += s.total; sum.discount += s.discount; sum.cost += cost; sum.profit += profit;
    const b = series[bucketIndex(period, s.ts, start)];
    if (b) { b.revenue += s.total; b.profit += profit; b.count += 1; }
    bump(seller, s.sellerId, () => ({ sellerId: s.sellerId, name: s.sellerName, count: 0, revenue: 0 }), (r) => { r.count++; r.revenue += s.total; r.name = s.sellerName; });
    bump(pay, s.paymentMethod, () => ({ method: s.paymentMethod, count: 0, revenue: 0 }), (r) => { r.count++; r.revenue += s.total; });
    const factor = s.subtotal > 0 ? s.total / s.subtotal : 0; // ቅናሹ በእቃዎች መካከል በተመጣጣኝ ይከፋፈላል
    for (const it of s.items) {
      const rev = it.price * it.qty * factor;
      const prof = rev - it.cost * it.qty;
      sum.itemsSold += it.qty;
      bump(prod, it.productId, () => ({ productId: it.productId, name: it.name, variant: it.variant, qty: 0, revenue: 0, profit: 0 }), (r) => { r.qty += it.qty; r.revenue += rev; r.profit += prof; });
      const c = it.category || 'ሌላ';
      bump(cat, c, () => ({ category: c, qty: 0, revenue: 0, profit: 0 }), (r) => { r.qty += it.qty; r.revenue += rev; r.profit += prof; });
    }
  }
  const clean = (o) => { for (const k of Object.keys(o)) if (typeof o[k] === 'number') o[k] = round2(o[k]); return o; };
  const list = (map) => [...map.values()].map(clean).sort((a, b) => b.revenue - a.revenue);
  sum.avgSale = valid.length ? sum.revenue / valid.length : 0;
  sum.voidedCount = voided.length;
  sum.voidedAmount = voided.reduce((a, s) => a + s.total, 0);
  return {
    period, from: localDateStr(start), to: localDateStr(end - 1), summary: clean(sum), series: series.map(clean),
    topProducts: list(prod), bySeller: list(seller), byCategory: list(cat), byPayment: list(pay),
  };
}
async function buildReport(db, period, dateStr) {
  const { start, end } = periodRange(period, dateStr);
  return summarize(period, start, end, await loadSales(db, 'ts >= ? AND ts < ?', [start, end], { limit: null }));
}

// ---------------------------------------------------------------- ሽያጭ
async function createSale(db, user, body) {
  if (!Array.isArray(body.items) || body.items.length === 0) throw bad('ቢያንስ አንድ እቃ ይምረጡ');
  if (body.items.length > 100) throw bad('በአንድ ሽያጭ ከ100 በላይ ዓይነት እቃ መሸጥ አይቻልም');
  const wanted = new Map();
  for (const it of body.items) {
    if (!it || typeof it !== 'object') throw bad('የተሳሳተ ጥያቄ');
    const pid = intNum(it.productId, 'የምርት መለያ', 1);
    const qty = intNum(it.qty, 'ብዛት', 1, 100000);
    wanted.set(pid, (wanted.get(pid) || 0) + qty);
  }
  const discountIn = body.discount === undefined || body.discount === '' || body.discount === null ? 0 : money(body.discount, 'ቅናሽ');
  const method = body.paymentMethod === undefined ? 'cash' : body.paymentMethod;
  if (!PAYMENT_METHODS.includes(method)) throw bad('የክፍያ ዘዴ የተሳሳተ ነው');

  const saleId = await db.transaction(async (tx) => {
    const ids = [...wanted.keys()];
    const found = new Map((await tx.execute(`SELECT * FROM products WHERE id IN (${ids.map(() => '?').join(',')})`, ids)).rows.map((r) => [r.id, productRow(r)]));
    const lines = [];
    let subtotal = 0;
    for (const [pid, qty] of wanted) {
      const p = found.get(pid);
      if (!p || !p.active) throw bad('አንድ ምርት አልተገኘም ወይም ተሰርዟል');
      if (p.stock < qty) throw bad(`"${p.name}${p.variant ? ' ' + p.variant : ''}" በቂ ክምችት የለም (ቀሪ: ${p.stock})`);
      lines.push({ p, qty });
      subtotal += p.price * qty; // ዋጋው ሁልጊዜ ከ server ዳታቤዝ ነው የሚወሰደው
    }
    subtotal = round2(subtotal);
    if (discountIn > subtotal) throw bad('ቅናሽ ከጠቅላላ ዋጋ መብለጥ አይችልም');
    const now = Date.now();
    const ins = await tx.execute(
      'INSERT INTO sales (receipt_no, ts, created, seller_id, seller_name, subtotal, discount, total, payment_method, voided) VALUES (?,?,?,?,?,?,?,?,?,0)',
      ['', now, new Date(now).toISOString(), user.id, user.name, subtotal, discountIn, round2(subtotal - discountIn), method],
    );
    const id = ins.lastInsertRowid;
    await tx.execute('UPDATE sales SET receipt_no = ? WHERE id = ?', ['R-' + String(id).padStart(6, '0'), id]);
    await tx.execute(
      `INSERT INTO sale_items (sale_id, product_id, name, variant, category, qty, price, cost) VALUES ${lines.map(() => '(?,?,?,?,?,?,?,?)').join(',')}`,
      lines.flatMap(({ p, qty }) => [id, p.id, p.name, p.variant, p.category, qty, p.price, p.cost]),
    );
    for (const { p, qty } of lines) {
      const u = await tx.execute('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ? AND active = 1', [qty, p.id, qty]);
      if (u.rowsAffected !== 1) throw bad(`"${p.name}" በቂ ክምችት የለም`);
    }
    const nowIso = new Date().toISOString();
    await tx.execute(
      `INSERT INTO stock_logs (product_id, product_name, delta, balance, reason, note, ref, by_id, by_name, created) VALUES ${lines.map(() => "(?,?,?,?,'sale',?,?,?,?,?)").join(',')}`,
      lines.flatMap(({ p, qty }) => [p.id, p.name + (p.variant ? ' ' + p.variant : ''), -qty, p.stock - qty, 'R-' + String(id).padStart(6, '0'), id, user.id, user.name, nowIso]),
    );
    return id;
  });
  return (await loadSales(db, 'id = ?', [saleId]))[0];
}

async function querySales(db, user, q) {
  const isOwner = user.role === 'owner';
  const today = localDateStr(Date.now());
  const from = isOwner ? q.from || today : today;
  const to = isOwner ? q.to || from : today;
  const f = parseDateStr(from), t = parseDateStr(to);
  if (!f || !t) throw bad('የተሳሳተ ቀን');
  const fromMs = localStartMs(f.y, f.m, f.d);
  const toMs = localStartMs(t.y, t.m, t.d + 1);
  if (toMs <= fromMs) throw bad('የቀን ክልል የተሳሳተ ነው');
  if (toMs - fromMs > 400 * DAY_MS) throw bad('የቀን ክልል ከ400 ቀን መብለጥ አይችልም');
  let where = 'ts >= ? AND ts < ?';
  const args = [fromMs, toMs];
  if (!isOwner) { where += ' AND seller_id = ?'; args.push(user.id); }
  else if (q.sellerId) { where += ' AND seller_id = ?'; args.push(Number(q.sellerId) || 0); }
  const LIMIT = 3000;
  const count = (await db.execute(`SELECT COUNT(*) AS c FROM sales WHERE ${where}`, args)).rows[0].c;
  const sales = await loadSales(db, where, args, { limit: LIMIT });
  return { from, to, count, truncated: count > LIMIT, sales: sales.map((s) => saleView(s, isOwner)) };
}

// ---------------------------------------------------------------- ምርት
function parseProductFields(body, isCreate) {
  const f = {
    name: reqStr(body.name, 'የምርት ስም', { max: 80 }),
    variant: optStr(body.variant, 'መጠን/ቀለም', 40),
    category: reqStr(body.category, 'ምድብ', { max: 40 }),
    sku: optStr(body.sku, 'ኮድ', 40),
    price: money(body.price, 'የመሸጫ ዋጋ'),
    cost: money(body.cost, 'የግዢ ዋጋ'),
    minStock: intNum(body.minStock === undefined || body.minStock === '' ? 0 : body.minStock, 'ዝቅተኛ ክምችት', 0, 100000),
  };
  if (isCreate) f.stock = intNum(body.stock === undefined || body.stock === '' ? 0 : body.stock, 'ክምችት', 0, 1e6);
  return f;
}
async function assertUniqueProduct(tx, f, exceptId) {
  const r = await tx.execute('SELECT id FROM products WHERE lower(name) = lower(?) AND lower(variant) = lower(?) AND id <> ?', [f.name, f.variant, exceptId || 0]);
  if (r.rows.length) throw bad('ይህ ምርት (ከዚሁ መጠን/ቀለም ጋር) ከዚህ በፊት ተመዝግቧል');
}
async function needProduct(db, idStr) {
  const p = await getProduct(db, Number(idStr));
  if (!p) throw new HttpError(404, 'ምርቱ አልተገኘም');
  return p;
}
async function needUser(db, idStr) {
  const u = await getUserById(db, Number(idStr));
  if (!u) throw new HttpError(404, 'ተጠቃሚው አልተገኘም');
  return u;
}

// ---------------------------------------------------------------- Routes
const routes = [];
function add(method, pattern, roles, handler) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-z]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, roles, handler });
}
const ANY = ['owner', 'seller'];
const OWNER = ['owner'];

add('GET', '/api/setup-status', null, async ({ db }) => ({
  needsSetup: (await db.execute('SELECT COUNT(*) AS c FROM users')).rows[0].c === 0,
  setupCodeRequired: !!process.env.SETUP_CODE,
  shopName: await shopName(db),
  tzOffsetMin: TZ_OFFSET_MIN,
}));

add('POST', '/api/setup', null, async ({ db, body }) => {
  secret(); // AUTH_SECRET መኖሩን መጀመሪያ ያረጋግጣል
  if (process.env.SETUP_CODE && !safeEqual(body.setupCode || '', process.env.SETUP_CODE)) throw new HttpError(403, 'የማዋቀሪያ ኮድ ትክክል አይደለም');
  const shop = reqStr(body.shopName, 'የሱቅ ስም', { max: 60 });
  const name = reqStr(body.name, 'ስም', { max: 60 });
  const username = validUsername(body.username);
  const pw = validPassword(body.password);
  const pwh = await hashPassword(pw);
  const userId = await db.transaction(async (tx) => {
    if ((await tx.execute('SELECT COUNT(*) AS c FROM users')).rows[0].c > 0) throw new HttpError(403, 'ሲስተሙ ቀድሞ ተዘጋጅቷል');
    const r = await tx.execute('INSERT INTO users (name, username, role, salt, hash, pv, active, is_main, created_at) VALUES (?,?,?,?,?,0,1,1,?)',
      [name, username, 'owner', pwh.salt, pwh.hash, new Date().toISOString()]);
    await tx.execute("INSERT OR REPLACE INTO settings (k, v) VALUES ('shopName', ?)", [shop]);
    return r.lastInsertRowid;
  });
  const user = await getUserById(db, userId);
  return { token: issueToken(user), user: publicUser(user), shopName: shop };
});

add('POST', '/api/login', null, async ({ db, body, ip }) => {
  secret();
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const key = `${ip}|${username}`.slice(0, 200);
  const now = Date.now();
  const att = (await db.execute('SELECT * FROM login_attempts WHERE akey = ?', [key])).rows[0];
  if (att && att.until_ts > now) throw new HttpError(429, 'ብዙ ጊዜ ተሳስተዋል። ከ15 ደቂቃ በኋላ እንደገና ይሞክሩ።');
  const user = userRow((await db.execute('SELECT * FROM users WHERE username = ?', [username])).rows[0]);
  if (!user || !user.active || !(await verifyPassword(password, user))) {
    const fresh = !att || now - att.first_ts > 15 * 60000;
    const fails = fresh ? 1 : att.fails + 1;
    await db.execute('INSERT OR REPLACE INTO login_attempts (akey, fails, first_ts, until_ts) VALUES (?,?,?,?)',
      [key, fails, fresh ? now : att.first_ts, fails >= 5 ? now + 15 * 60000 : 0]);
    throw new HttpError(401, 'የተጠቃሚ ስም ወይም የይለፍ ቃል ትክክል አይደለም');
  }
  if (att) await db.execute('DELETE FROM login_attempts WHERE akey = ?', [key]);
  return { token: issueToken(user), user: publicUser(user) };
});

add('GET', '/api/me', ANY, async ({ db, user }) => ({ ...publicUser(user), shopName: await shopName(db) }));

add('POST', '/api/change-password', ANY, async ({ db, user, body }) => {
  if (typeof body.current !== 'string' || !(await verifyPassword(body.current, user))) throw bad('አሁን ያለው የይለፍ ቃል ትክክል አይደለም');
  const pwh = await hashPassword(validPassword(body.next));
  await db.execute('UPDATE users SET salt = ?, hash = ?, pv = pv + 1 WHERE id = ?', [pwh.salt, pwh.hash, user.id]);
  return { token: issueToken({ ...user, pv: user.pv + 1 }) };
});

add('PUT', '/api/settings', OWNER, async ({ db, body }) => {
  const shop = reqStr(body.shopName, 'የሱቅ ስም', { max: 60 });
  await db.execute("INSERT OR REPLACE INTO settings (k, v) VALUES ('shopName', ?)", [shop]);
  return { shopName: shop };
});

// ---- ተጠቃሚዎች
add('GET', '/api/users', OWNER, async ({ db }) => (await db.execute('SELECT * FROM users ORDER BY id')).rows.map((r) => publicUser(userRow(r))));

add('POST', '/api/users', OWNER, async ({ db, body }) => {
  const name = reqStr(body.name, 'ስም', { max: 60 });
  const username = validUsername(body.username);
  const pw = validPassword(body.password);
  const role = body.role === 'owner' ? 'owner' : body.role === 'seller' ? 'seller' : null;
  if (!role) throw bad('ሚና (ባለቤት/ሻጭ) ይምረጡ');
  if ((await db.execute('SELECT id FROM users WHERE username = ?', [username])).rows.length) throw bad('ይህ የተጠቃሚ ስም ተይዟል');
  const pwh = await hashPassword(pw);
  const r = await db.execute('INSERT INTO users (name, username, role, salt, hash, pv, active, is_main, created_at) VALUES (?,?,?,?,?,0,1,0,?)',
    [name, username, role, pwh.salt, pwh.hash, new Date().toISOString()]);
  return publicUser(await getUserById(db, r.lastInsertRowid));
});

add('PUT', '/api/users/:id', OWNER, async ({ db, params, body, user: me }) => {
  const u = await needUser(db, params.id);
  const sets = [], args = [];
  if (body.name !== undefined) { sets.push('name = ?'); args.push(reqStr(body.name, 'ስም', { max: 60 })); }
  if (body.role !== undefined) {
    if (body.role !== 'owner' && body.role !== 'seller') throw bad('የተሳሳተ ሚና');
    if (body.role !== u.role && (u.isMain || u.id === me.id)) throw bad('የዚህን መለያ ሚና መቀየር አይቻልም');
    sets.push('role = ?'); args.push(body.role);
  }
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') throw bad('የተሳሳተ ሁኔታ');
    if (!body.active && (u.isMain || u.id === me.id)) throw bad('ይህን መለያ ማቋረጥ አይቻልም');
    sets.push('active = ?'); args.push(body.active ? 1 : 0);
  }
  if (body.password !== undefined && body.password !== '') {
    const pwh = await hashPassword(validPassword(body.password));
    sets.push('salt = ?', 'hash = ?', 'pv = pv + 1'); args.push(pwh.salt, pwh.hash);
  }
  if (sets.length) await db.execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...args, u.id]);
  return publicUser(await getUserById(db, u.id));
});

// ---- ምርቶች
add('GET', '/api/products', ANY, async ({ db, user }) => {
  const isOwner = user.role === 'owner';
  const rows = (await db.execute(isOwner ? 'SELECT * FROM products' : 'SELECT * FROM products WHERE active = 1')).rows.map(productRow);
  return rows.map((p) => productView(p, isOwner)).sort((a, b) => (a.category + a.name + a.variant).localeCompare(b.category + b.name + b.variant));
});

add('POST', '/api/products', OWNER, async ({ db, body, user }) => {
  const f = parseProductFields(body, true);
  const id = await db.transaction(async (tx) => {
    await assertUniqueProduct(tx, f, null);
    const r = await tx.execute('INSERT INTO products (name, variant, category, sku, price, cost, stock, min_stock, active, created_at) VALUES (?,?,?,?,?,?,?,?,1,?)',
      [f.name, f.variant, f.category, f.sku, f.price, f.cost, f.stock, f.minStock, new Date().toISOString()]);
    if (f.stock > 0) await logStock(tx, { id: r.lastInsertRowid, name: f.name, variant: f.variant }, f.stock, f.stock, 'initial', user, 'መጀመሪያ ክምችት', null);
    return r.lastInsertRowid;
  });
  return productView(await getProduct(db, id), true);
});

add('PUT', '/api/products/:id', OWNER, async ({ db, params, body }) => {
  const p = await needProduct(db, params.id);
  if (body.active !== undefined && Object.keys(body).length === 1) {
    if (typeof body.active !== 'boolean') throw bad('የተሳሳተ ሁኔታ');
    await db.execute('UPDATE products SET active = ? WHERE id = ?', [body.active ? 1 : 0, p.id]);
  } else {
    const f = parseProductFields(body, false);
    await db.transaction(async (tx) => {
      await assertUniqueProduct(tx, f, p.id);
      await tx.execute('UPDATE products SET name=?, variant=?, category=?, sku=?, price=?, cost=?, min_stock=?, active=? WHERE id=?',
        [f.name, f.variant, f.category, f.sku, f.price, f.cost, f.minStock, typeof body.active === 'boolean' ? (body.active ? 1 : 0) : (p.active ? 1 : 0), p.id]);
    });
  }
  return productView(await getProduct(db, p.id), true);
});

add('POST', '/api/products/:id/stock', OWNER, async ({ db, params, body, user }) => {
  const change = Number(body.change);
  if (!Number.isInteger(change) || change === 0 || Math.abs(change) > 1e6) throw bad('ብዛቱ ከ0 የተለየ ሙሉ ቁጥር መሆን አለበት');
  const reason = optStr(body.reason, 'ምክንያት', 60) || 'adjust';
  const note = optStr(body.note, 'ማስታወሻ', 200);
  const pid = Number(params.id);
  await db.transaction(async (tx) => {
    const p = await getProduct(tx, pid);
    if (!p) throw new HttpError(404, 'ምርቱ አልተገኘም');
    if (p.stock + change < 0) throw bad(`ክምችት ከዜሮ በታች መሆን አይችልም (አሁን: ${p.stock})`);
    await tx.execute('UPDATE products SET stock = stock + ? WHERE id = ?', [change, pid]);
    await logStock(tx, p, change, p.stock + change, reason, user, note, null);
  });
  return productView(await getProduct(db, pid), true);
});

add('GET', '/api/products/:id/log', OWNER, async ({ db, params }) => {
  const p = await needProduct(db, params.id);
  const rows = (await db.execute('SELECT * FROM stock_logs WHERE product_id = ? ORDER BY id DESC LIMIT 50', [p.id])).rows;
  return rows.map((l) => ({ id: l.id, productId: l.product_id, productName: l.product_name, change: l.delta, balance: l.balance, reason: l.reason, note: l.note, byName: l.by_name, date: l.created }));
});

// ---- ሽያጭ
add('POST', '/api/sales', ANY, async ({ db, user, body }) => saleView(await createSale(db, user, body), user.role === 'owner'));

add('GET', '/api/sales', ANY, async ({ db, user, query }) => querySales(db, user, query));

add('POST', '/api/sales/:id/void', OWNER, async ({ db, params, body, user }) => {
  const reason = reqStr(body.reason, 'የመሰረዝ ምክንያት', { max: 200 });
  const sid = Number(params.id);
  await db.transaction(async (tx) => {
    const s = (await loadSales(tx, 'id = ?', [sid]))[0];
    if (!s) throw new HttpError(404, 'ደረሰኙ አልተገኘም');
    if (s.voided) throw bad('ይህ ደረሰኝ ቀድሞ ተሰርዟል');
    await tx.execute('UPDATE sales SET voided = 1, voided_at = ?, voided_by_name = ?, void_reason = ? WHERE id = ?', [new Date().toISOString(), user.name, reason, sid]);
    for (const it of s.items) {
      const p = await getProduct(tx, it.productId);
      if (!p) continue;
      await tx.execute('UPDATE products SET stock = stock + ? WHERE id = ?', [it.qty, p.id]);
      await logStock(tx, p, it.qty, p.stock + it.qty, 'void', user, `${s.receiptNo} ተሰረዘ`, sid);
    }
  });
  return saleView((await loadSales(db, 'id = ?', [sid]))[0], true);
});

// ---- ሪፖርት እና ዳሽቦርድ
add('GET', '/api/reports', OWNER, async ({ db, query }) => {
  if (query.date && !parseDateStr(query.date)) throw bad('የተሳሳተ ቀን');
  return buildReport(db, query.period || 'daily', query.date);
});

add('GET', '/api/dashboard', OWNER, async ({ db }) => {
  const m = periodRange('monthly');
  const d = periodRange('daily');
  const monthSales = await loadSales(db, 'ts >= ? AND ts < ?', [m.start, m.end]);
  const low = (await db.execute('SELECT * FROM products WHERE active = 1 AND stock <= min_stock ORDER BY stock ASC')).rows.map(productRow);
  const prodCount = (await db.execute('SELECT COUNT(*) AS c FROM products WHERE active = 1')).rows[0].c;
  const recent = await loadSales(db, '1 = 1', [], { limit: 8 });
  return {
    today: summarize('daily', d.start, d.end, monthSales).summary,
    month: summarize('monthly', m.start, m.end, monthSales).summary,
    lowStock: low.map((p) => productView(p, true)),
    productCount: prodCount,
    recent: recent.map((s) => saleView(s, true)),
  };
});

// ---------------------------------------------------------------- ጥያቄ ማስተናገጃ
async function authenticate(db, token) {
  const p = verifyToken(token);
  const user = p && (await getUserById(db, p.uid));
  if (!user || !user.active || (user.pv || 0) !== p.pv) throw new HttpError(401, 'እባክዎ እንደገና ይግቡ');
  return user;
}

async function handle({ method, url, body, token, ip }) {
  try {
    const db = getDb();
    await ensureSchema(db);
    const u = new URL(String(url || ''), 'http://local');
    const route = routes.find((r) => r.method === method && r.re.test(u.pathname));
    if (!route) throw new HttpError(404, 'አልተገኘም');
    const m = route.re.exec(u.pathname);
    const params = {};
    route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    let user = null;
    if (route.roles) {
      secret();
      user = await authenticate(db, token);
      if (!route.roles.includes(user.role)) throw new HttpError(403, 'ይህን ለማድረግ ፈቃድ የለዎትም');
    }
    const result = await route.handler({
      db, params, query: Object.fromEntries(u.searchParams), body: body && typeof body === 'object' && !Array.isArray(body) ? body : {}, user, ip: ip || 'unknown',
    });
    return { status: 200, data: result === undefined ? { ok: true } : result };
  } catch (e) {
    if (e instanceof HttpError) return { status: e.status, data: { error: e.message } };
    if (e && e.status && e.message) return { status: e.status, data: { error: e.message } };
    console.error('ያልተጠበቀ ስህተት:', e);
    return { status: 500, data: { error: 'በአገልጋዩ ላይ ስህተት ተፈጥሯል' } };
  }
}

module.exports = { handle };
