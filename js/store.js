/* በ browser ውስጥ የሚሰራ "አገልጋይ"።
 * ምንም server የለም — ዳታ በዚህ መሳሪያ browser (IndexedDB) ውስጥ ይቀመጣል።
 * ወደ ሌላ መሳሪያ ለማስተላለፍ በፋይል export / import ይደረጋል (ዳታ ገጽን ይመልከቱ)።
 */
(function () {
  'use strict';

  const PAYMENT_METHODS = ['cash', 'telebirr', 'bank'];
  const DAY_MS = 86400000;
  const FILE_ID = 'sports-shop-pos';
  const FILE_VERSION = 1;
  const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
  const IDB_NAME = 'sports-shop';
  const LS_KEY = 'sports-shop-db';

  class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const bad = (m) => new HttpError(400, m);

  // ---------------------------------------------------------------- ቀን/ሰዓት
  let tz = 180;
  const pad = (n) => String(n).padStart(2, '0');
  function localParts(ms) {
    const d = new Date(ms + tz * 60000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
  }
  function localDateStr(ms) {
    const p = localParts(ms);
    return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}`;
  }
  const localStartMs = (y, m, d) => Date.UTC(y, m, d) - tz * 60000;
  function parseDateStr(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    const y = +m[1], mo = +m[2] - 1, d = +m[3];
    const t = new Date(Date.UTC(y, mo, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo || t.getUTCDate() !== d) return null;
    return { y, m: mo, d };
  }

  // ---------------------------------------------------------------- ማከማቻ (IndexedDB, ካልተገኘ localStorage)
  let db = null;
  let idbPromise = null;
  const useIdb = typeof indexedDB !== 'undefined';

  function idb() {
    if (!idbPromise) {
      idbPromise = new Promise((res, rej) => {
        const r = indexedDB.open(IDB_NAME, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
        r.onblocked = () => rej(new Error('blocked'));
      });
    }
    return idbPromise;
  }
  async function storeGet() {
    if (!useIdb) return localStorage.getItem(LS_KEY);
    const d = await idb();
    return new Promise((res, rej) => {
      const rq = d.transaction('kv', 'readonly').objectStore('kv').get('db');
      rq.onsuccess = () => res(rq.result || null);
      rq.onerror = () => rej(rq.error);
    });
  }
  async function storePut(str) {
    if (!useIdb) return localStorage.setItem(LS_KEY, str);
    const d = await idb();
    return new Promise((res, rej) => {
      const tx = d.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(str, 'db');
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('aborted'));
    });
  }

  let saveChain = Promise.resolve();
  let channel = null;
  function saveDb() {
    const snap = JSON.stringify(db);
    const p = saveChain.catch(() => {}).then(() => storePut(snap));
    saveChain = p;
    return p.then(
      () => { if (channel) channel.postMessage('changed'); },
      () => { throw new HttpError(500, 'ዳታውን በዚህ መሳሪያ ላይ ማስቀመጥ አልተቻለም። የ browser ማከማቻ ሞልቷል ወይም ተከልክሏል።'); },
    );
  }

  function randCode(n) {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const b = crypto.getRandomValues(new Uint8Array(n));
    return Array.from(b, (x) => abc[x % abc.length]).join('');
  }
  function emptyDb() {
    return {
      meta: { counters: {}, deviceId: randCode(3), saleSeq: 0, mode: 'owner', lastBackup: null },
      settings: { shopName: 'የስፖርት ትጥቅ ሱቅ', tzOffsetMin: 180 },
      users: [], products: [], sales: [], stockLogs: [],
    };
  }
  function normalizeDb(x) {
    const base = emptyDb();
    const out = {
      meta: Object.assign(base.meta, x.meta || {}),
      settings: Object.assign(base.settings, x.settings || {}),
      users: x.users || [], products: x.products || [], sales: x.sales || [], stockLogs: x.stockLogs || [],
    };
    if (!out.meta.counters || typeof out.meta.counters !== 'object') out.meta.counters = {};
    return out;
  }
  async function loadDb() {
    const raw = await storeGet();
    db = raw ? normalizeDb(JSON.parse(raw)) : emptyDb();
    tz = Number.isFinite(db.settings.tzOffsetMin) ? db.settings.tzOffsetMin : 180;
  }
  function nextId(kind) {
    const c = db.meta.counters;
    c[kind] = (c[kind] || 0) + 1;
    return c[kind];
  }

  // ---------------------------------------------------------------- የይለፍ ቃል (PBKDF2) እና ክፍለ ጊዜ
  const enc = new TextEncoder();
  const hex = (buf) => Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('');
  const unhex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
  async function pbkdf2(pw, saltHex) {
    if (!crypto.subtle) throw new HttpError(500, 'ይህ ገጽ በ https (ወይም localhost) ብቻ ነው የሚሰራው');
    const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unhex(saltHex), iterations: 150000, hash: 'SHA-256' }, key, 256));
  }
  async function hashPassword(pw) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    return { salt, hash: await pbkdf2(pw, salt) };
  }
  async function verifyPassword(pw, user) {
    const h = await pbkdf2(pw, user.salt);
    if (h.length !== user.hash.length) return false;
    let diff = 0;
    for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ user.hash.charCodeAt(i);
    return diff === 0;
  }
  const issueToken = (u) => `${u.id}.${u.pv || 0}.${Date.now() + TOKEN_TTL_MS}`;
  function authenticate(token) {
    const [uid, pv, exp] = String(token || '').split('.').map(Number);
    const user = db.users.find((u) => u.id === uid);
    if (!user || !user.active || (user.pv || 0) !== pv || !(exp > Date.now())) throw new HttpError(401, 'እባክዎ እንደገና ይግቡ');
    return user;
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
  function hexStr(v, len, label) {
    if (typeof v !== 'string' || !new RegExp(`^[0-9a-f]{${len}}$`).test(v)) throw bad(`${label} የተሳሳተ ነው`);
    return v;
  }

  // ---------------------------------------------------------------- እይታዎች
  const publicUser = (u) => ({
    id: u.id, name: u.name, username: u.username, role: u.role,
    active: u.active, isMain: !!u.isMain, createdAt: u.createdAt,
  });
  function productView(p, isOwner) {
    const v = {
      id: p.id, name: p.name, variant: p.variant, category: p.category, sku: p.sku,
      price: p.price, stock: p.stock, minStock: p.minStock, active: p.active,
    };
    if (isOwner) v.cost = p.cost;
    return v;
  }
  const saleCost = (s) => s.items.reduce((a, i) => a + i.cost * i.qty, 0);
  const saleProfit = (s) => round2(s.total - saleCost(s));
  function saleView(s, isOwner) {
    const out = {
      id: s.id, receiptNo: s.receiptNo, date: s.date, sellerId: s.sellerId, sellerName: s.sellerName,
      items: s.items.map((i) => ({
        productId: i.productId, name: i.name, variant: i.variant, category: i.category,
        qty: i.qty, price: i.price, ...(isOwner ? { cost: i.cost } : {}),
      })),
      subtotal: s.subtotal, discount: s.discount, total: s.total,
      paymentMethod: s.paymentMethod, voided: !!s.voided,
    };
    if (isOwner) {
      out.profit = saleProfit(s);
      if (s.voided) { out.voidedAt = s.voidedAt; out.voidedByName = s.voidedByName; out.voidReason = s.voidReason; }
    }
    return out;
  }
  function logStock(p, change, reason, user, note, ref, dateIso) {
    if (db.meta.mode === 'seller') return; // የሻጭ መሳሪያ ላይ ታሪክ አይያዝም
    db.stockLogs.push({
      id: nextId('stocklog'), productId: p.id,
      productName: p.name + (p.variant ? ' ' + p.variant : ''),
      change, balance: p.stock, reason, note: note || '', ref: ref || null,
      by: user.id, byName: user.name, date: dateIso || new Date().toISOString(),
    });
  }

  // ---------------------------------------------------------------- ሪፖርት
  function periodRange(period, dateStr) {
    const parsed = parseDateStr(dateStr);
    const base = parsed || localParts(Date.now());
    const { y, m, d } = base;
    let start, end;
    switch (period) {
      case 'daily': start = localStartMs(y, m, d); end = localStartMs(y, m, d + 1); break;
      case 'weekly': {
        const dow = new Date(Date.UTC(y, m, d)).getUTCDay();
        const back = (dow + 6) % 7;
        start = localStartMs(y, m, d - back); end = localStartMs(y, m, d - back + 7); break;
      }
      case 'monthly': start = localStartMs(y, m, 1); end = localStartMs(y, m + 1, 1); break;
      case 'yearly': start = localStartMs(y, 0, 1); end = localStartMs(y + 1, 0, 1); break;
      default: throw bad('የተሳሳተ የሪፖርት ዓይነት');
    }
    return { start, end };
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
  function buildReport(period, dateStr) {
    const { start, end } = periodRange(period, dateStr);
    const inRange = db.sales.filter((s) => s.ts >= start && s.ts < end);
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
      bump(seller, s.sellerId, () => ({ sellerId: s.sellerId, name: s.sellerName, count: 0, revenue: 0 }),
        (r) => { r.count++; r.revenue += s.total; r.name = s.sellerName; });
      bump(pay, s.paymentMethod, () => ({ method: s.paymentMethod, count: 0, revenue: 0 }),
        (r) => { r.count++; r.revenue += s.total; });
      const factor = s.subtotal > 0 ? s.total / s.subtotal : 0;
      for (const it of s.items) {
        const rev = it.price * it.qty * factor;
        const prof = rev - it.cost * it.qty;
        sum.itemsSold += it.qty;
        bump(prod, it.productId, () => ({ productId: it.productId, name: it.name, variant: it.variant, qty: 0, revenue: 0, profit: 0 }),
          (r) => { r.qty += it.qty; r.revenue += rev; r.profit += prof; });
        const c = it.category || 'ሌላ';
        bump(cat, c, () => ({ category: c, qty: 0, revenue: 0, profit: 0 }),
          (r) => { r.qty += it.qty; r.revenue += rev; r.profit += prof; });
      }
    }
    const clean = (o) => { for (const k of Object.keys(o)) if (typeof o[k] === 'number') o[k] = round2(o[k]); return o; };
    const list = (map, key = 'revenue') => [...map.values()].map(clean).sort((a, b) => b[key] - a[key]);
    sum.avgSale = valid.length ? sum.revenue / valid.length : 0;
    sum.voidedCount = voided.length;
    sum.voidedAmount = voided.reduce((a, s) => a + s.total, 0);
    return {
      period, from: localDateStr(start), to: localDateStr(end - 1),
      summary: clean(sum), series: series.map(clean),
      topProducts: list(prod), bySeller: list(seller), byCategory: list(cat), byPayment: list(pay),
    };
  }

  // ---------------------------------------------------------------- ሽያጭ
  function createSale(user, body) {
    if (!Array.isArray(body.items) || body.items.length === 0) throw bad('ቢያንስ አንድ እቃ ይምረጡ');
    if (body.items.length > 100) throw bad('በአንድ ሽያጭ ከ100 በላይ ዓይነት እቃ መሸጥ አይቻልም');
    const wanted = new Map();
    for (const it of body.items) {
      if (!it || typeof it !== 'object') throw bad('የተሳሳተ ጥያቄ');
      const pid = intNum(it.productId, 'የምርት መለያ', 1);
      const qty = intNum(it.qty, 'ብዛት', 1, 100000);
      wanted.set(pid, (wanted.get(pid) || 0) + qty);
    }
    const lines = [];
    let subtotal = 0;
    for (const [pid, qty] of wanted) {
      const p = db.products.find((x) => x.id === pid);
      if (!p || !p.active) throw bad('አንድ ምርት አልተገኘም ወይም ተሰርዟል');
      if (p.stock < qty) throw bad(`"${p.name}${p.variant ? ' ' + p.variant : ''}" በቂ ክምችት የለም (ቀሪ: ${p.stock})`);
      lines.push({ p, qty });
      subtotal += p.price * qty;
    }
    subtotal = round2(subtotal);
    const discount = body.discount === undefined || body.discount === '' || body.discount === null ? 0 : money(body.discount, 'ቅናሽ');
    if (discount > subtotal) throw bad('ቅናሽ ከጠቅላላ ዋጋ መብለጥ አይችልም');
    const method = body.paymentMethod === undefined ? 'cash' : body.paymentMethod;
    if (!PAYMENT_METHODS.includes(method)) throw bad('የክፍያ ዘዴ የተሳሳተ ነው');

    const now = new Date();
    let id = now.getTime() * 1000 + Math.floor(Math.random() * 1000); // በመሳሪያዎች መካከል የማይደገም
    while (db.sales.some((s) => s.id === id)) id++;
    db.meta.saleSeq = (db.meta.saleSeq || 0) + 1;
    const sale = {
      id,
      receiptNo: `${db.meta.deviceId}-${String(db.meta.saleSeq).padStart(4, '0')}`,
      date: now.toISOString(), ts: now.getTime(),
      sellerId: user.id, sellerName: user.name,
      items: lines.map(({ p, qty }) => ({
        productId: p.id, name: p.name, variant: p.variant, category: p.category, qty, price: p.price, cost: p.cost,
      })),
      subtotal, discount, total: round2(subtotal - discount),
      paymentMethod: method, voided: false, exported: false,
    };
    for (const { p, qty } of lines) {
      p.stock -= qty;
      logStock(p, -qty, 'sale', user, sale.receiptNo, sale.id);
    }
    db.sales.push(sale);
    return sale;
  }

  function querySales(user, q) {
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
    let list = db.sales.filter((s) => s.ts >= fromMs && s.ts < toMs);
    if (!isOwner) list = list.filter((s) => s.sellerId === user.id);
    else if (q.sellerId) list = list.filter((s) => s.sellerId === Number(q.sellerId));
    list.sort((a, b) => b.ts - a.ts);
    const LIMIT = 3000;
    return { from, to, count: list.length, truncated: list.length > LIMIT, sales: list.slice(0, LIMIT).map((s) => saleView(s, isOwner)) };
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
  function assertUniqueProduct(f, exceptId) {
    const key = (f.name + '|' + f.variant).toLowerCase();
    if (db.products.some((p) => p.id !== exceptId && (p.name + '|' + p.variant).toLowerCase() === key)) {
      throw bad('ይህ ምርት (ከዚሁ መጠን/ቀለም ጋር) ከዚህ በፊት ተመዝግቧል');
    }
  }
  function findProduct(idStr) {
    const p = db.products.find((x) => x.id === Number(idStr));
    if (!p) throw new HttpError(404, 'ምርቱ አልተገኘም');
    return p;
  }
  function findUser(idStr) {
    const u = db.users.find((x) => x.id === Number(idStr));
    if (!u) throw new HttpError(404, 'ተጠቃሚው አልተገኘም');
    return u;
  }

  // ---------------------------------------------------------------- ፋይል ማስገባት/ማውጣት
  function checkEnvelope(b, type) {
    const names = { sales: 'የሽያጭ', package: 'የፓኬጅ', backup: 'የ backup' };
    if (!b || typeof b !== 'object' || b.app !== FILE_ID || b.type !== type) throw bad(`ይህ ፋይል ትክክል አይደለም — ${names[type]} ፋይል ያስፈልጋል`);
    if (b.version !== FILE_VERSION) throw bad('የፋይሉ ስሪት አይደገፍም');
  }
  const envelope = (type, extra) => ({ app: FILE_ID, type, version: FILE_VERSION, exportedAt: new Date().toISOString(), shopName: db.settings.shopName, ...extra });

  function sanitizeSale(r) {
    if (!r || typeof r !== 'object') throw bad('sale');
    if (!Number.isSafeInteger(r.id) || r.id <= 0) throw bad('id');
    if (!Number.isSafeInteger(r.ts) || r.ts < 1e12 || r.ts > 4.2e12) throw bad('ts');
    if (typeof r.receiptNo !== 'string' || !/^[A-Za-z0-9-]{1,24}$/.test(r.receiptNo)) throw bad('receipt');
    if (!Array.isArray(r.items) || r.items.length < 1 || r.items.length > 100) throw bad('items');
    const items = r.items.map((i) => {
      if (!i || typeof i !== 'object') throw bad('item');
      return {
        productId: intNum(i.productId, 'p', 1), name: reqStr(i.name, 'n', { max: 80 }), variant: optStr(i.variant, 'v', 40),
        category: optStr(i.category, 'c', 40) || 'ሌላ', qty: intNum(i.qty, 'q', 1, 100000), price: money(i.price, 'pr'), cost: 0,
      };
    });
    const subtotal = round2(items.reduce((a, i) => a + i.price * i.qty, 0));
    const discount = money(r.discount || 0, 'd');
    if (discount > subtotal) throw bad('d');
    if (!PAYMENT_METHODS.includes(r.paymentMethod)) throw bad('pm');
    return {
      id: r.id, receiptNo: r.receiptNo, date: new Date(r.ts).toISOString(), ts: r.ts,
      sellerId: intNum(r.sellerId, 's', 1), sellerName: reqStr(r.sellerName, 'sn', { max: 60 }),
      items, subtotal, discount, total: round2(subtotal - discount), paymentMethod: r.paymentMethod, voided: false,
    };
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

  add('GET', '/api/setup-status', null, async () => ({
    needsSetup: db.users.length === 0, mode: db.meta.mode, shopName: db.settings.shopName, tzOffsetMin: tz,
  }));

  add('POST', '/api/setup', null, async ({ body }) => {
    if (db.users.length > 0) throw new HttpError(403, 'ሲስተሙ ቀድሞ ተዘጋጅቷል');
    const shopName = reqStr(body.shopName, 'የሱቅ ስም', { max: 60 });
    const name = reqStr(body.name, 'ስም', { max: 60 });
    const username = validUsername(body.username);
    const pw = validPassword(body.password);
    const user = {
      id: nextId('user'), name, username, role: 'owner', ...(await hashPassword(pw)), pv: 0,
      active: true, isMain: true, createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    db.settings.shopName = shopName;
    db.meta.mode = 'owner';
    await saveDb();
    return { token: issueToken(user), user: publicUser(user), shopName };
  });

  add('POST', '/api/login', null, async ({ body }) => {
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const user = db.users.find((u) => u.username === username);
    if (!user || !user.active || !(await verifyPassword(password, user))) throw new HttpError(401, 'የተጠቃሚ ስም ወይም የይለፍ ቃል ትክክል አይደለም');
    return { token: issueToken(user), user: publicUser(user) };
  });

  add('GET', '/api/me', ANY, async ({ user }) => ({ ...publicUser(user), shopName: db.settings.shopName }));

  add('POST', '/api/change-password', ANY, async ({ user, body }) => {
    if (typeof body.current !== 'string' || !(await verifyPassword(body.current, user))) throw bad('አሁን ያለው የይለፍ ቃል ትክክል አይደለም');
    const next = validPassword(body.next);
    Object.assign(user, await hashPassword(next));
    user.pv = (user.pv || 0) + 1;
    await saveDb();
    return { token: issueToken(user) };
  });

  add('PUT', '/api/settings', OWNER, async ({ body }) => {
    db.settings.shopName = reqStr(body.shopName, 'የሱቅ ስም', { max: 60 });
    await saveDb();
    return { shopName: db.settings.shopName };
  });

  // ---- ተጠቃሚዎች
  add('GET', '/api/users', OWNER, async () => db.users.map(publicUser));

  add('POST', '/api/users', OWNER, async ({ body }) => {
    const name = reqStr(body.name, 'ስም', { max: 60 });
    const username = validUsername(body.username);
    const pw = validPassword(body.password);
    const role = body.role === 'owner' ? 'owner' : body.role === 'seller' ? 'seller' : null;
    if (!role) throw bad('ሚና (ባለቤት/ሻጭ) ይምረጡ');
    if (db.users.some((u) => u.username === username)) throw bad('ይህ የተጠቃሚ ስም ተይዟል');
    const user = {
      id: nextId('user'), name, username, role, ...(await hashPassword(pw)), pv: 0,
      active: true, isMain: false, createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    await saveDb();
    return publicUser(user);
  });

  add('PUT', '/api/users/:id', OWNER, async ({ params, body, user: me }) => {
    const u = findUser(params.id);
    if (body.name !== undefined) u.name = reqStr(body.name, 'ስም', { max: 60 });
    if (body.role !== undefined) {
      if (body.role !== 'owner' && body.role !== 'seller') throw bad('የተሳሳተ ሚና');
      if (body.role !== u.role && (u.isMain || u.id === me.id)) throw bad('የዚህን መለያ ሚና መቀየር አይቻልም');
      u.role = body.role;
    }
    if (body.active !== undefined) {
      if (typeof body.active !== 'boolean') throw bad('የተሳሳተ ሁኔታ');
      if (!body.active && (u.isMain || u.id === me.id)) throw bad('ይህን መለያ ማቋረጥ አይቻልም');
      u.active = body.active;
    }
    if (body.password !== undefined && body.password !== '') {
      Object.assign(u, await hashPassword(validPassword(body.password)));
      u.pv = (u.pv || 0) + 1;
    }
    await saveDb();
    return publicUser(u);
  });

  // ---- ምርቶች
  add('GET', '/api/products', ANY, async ({ user }) => {
    const isOwner = user.role === 'owner';
    return db.products.filter((p) => isOwner || p.active).map((p) => productView(p, isOwner))
      .sort((a, b) => (a.category + a.name + a.variant).localeCompare(b.category + b.name + b.variant));
  });

  add('POST', '/api/products', OWNER, async ({ body, user }) => {
    const f = parseProductFields(body, true);
    assertUniqueProduct(f, null);
    const p = { id: nextId('product'), ...f, active: true, createdAt: new Date().toISOString() };
    db.products.push(p);
    if (p.stock > 0) logStock(p, p.stock, 'initial', user, 'መጀመሪያ ክምችት', null);
    await saveDb();
    return productView(p, true);
  });

  add('PUT', '/api/products/:id', OWNER, async ({ params, body }) => {
    const p = findProduct(params.id);
    if (body.active !== undefined && Object.keys(body).length === 1) {
      if (typeof body.active !== 'boolean') throw bad('የተሳሳተ ሁኔታ');
      p.active = body.active;
    } else {
      const f = parseProductFields(body, false);
      assertUniqueProduct(f, p.id);
      Object.assign(p, f);
      if (typeof body.active === 'boolean') p.active = body.active;
    }
    await saveDb();
    return productView(p, true);
  });

  add('POST', '/api/products/:id/stock', OWNER, async ({ params, body, user }) => {
    const p = findProduct(params.id);
    const change = Number(body.change);
    if (!Number.isInteger(change) || change === 0 || Math.abs(change) > 1e6) throw bad('ብዛቱ ከ0 የተለየ ሙሉ ቁጥር መሆን አለበት');
    if (p.stock + change < 0) throw bad(`ክምችት ከዜሮ በታች መሆን አይችልም (አሁን: ${p.stock})`);
    p.stock += change;
    const reason = optStr(body.reason, 'ምክንያት', 60) || 'adjust';
    logStock(p, change, reason, user, optStr(body.note, 'ማስታወሻ', 200), null);
    await saveDb();
    return productView(p, true);
  });

  add('GET', '/api/products/:id/log', OWNER, async ({ params }) => {
    const p = findProduct(params.id);
    return db.stockLogs.filter((l) => l.productId === p.id).slice(-50).reverse();
  });

  // ---- ሽያጭ
  add('POST', '/api/sales', ANY, async ({ user, body }) => {
    const sale = createSale(user, body);
    await saveDb();
    return saleView(sale, user.role === 'owner');
  });

  add('GET', '/api/sales', ANY, async ({ user, query }) => querySales(user, query));

  add('POST', '/api/sales/:id/void', OWNER, async ({ params, body, user }) => {
    const s = db.sales.find((x) => x.id === Number(params.id));
    if (!s) throw new HttpError(404, 'ደረሰኙ አልተገኘም');
    if (s.voided) throw bad('ይህ ደረሰኝ ቀድሞ ተሰርዟል');
    const reason = reqStr(body.reason, 'የመሰረዝ ምክንያት', { max: 200 });
    s.voided = true; s.voidedAt = new Date().toISOString(); s.voidedBy = user.id; s.voidedByName = user.name; s.voidReason = reason;
    for (const it of s.items) {
      const p = db.products.find((x) => x.id === it.productId);
      if (p) { p.stock += it.qty; logStock(p, it.qty, 'void', user, `${s.receiptNo} ተሰረዘ`, s.id); }
    }
    await saveDb();
    return saleView(s, true);
  });

  // ---- ሪፖርት እና ዳሽቦርድ
  add('GET', '/api/reports', OWNER, async ({ query }) => {
    const period = query.period || 'daily';
    if (query.date && !parseDateStr(query.date)) throw bad('የተሳሳተ ቀን');
    return buildReport(period, query.date);
  });

  add('GET', '/api/dashboard', OWNER, async () => ({
    today: buildReport('daily').summary,
    month: buildReport('monthly').summary,
    lowStock: db.products.filter((p) => p.active && p.stock <= p.minStock).sort((a, b) => a.stock - b.stock).map((p) => productView(p, true)),
    productCount: db.products.filter((p) => p.active).length,
    salesCount: db.sales.length,
    lastBackup: db.meta.lastBackup,
    recent: db.sales.slice().sort((a, b) => b.ts - a.ts).slice(0, 8).map((s) => saleView(s, true)),
  }));

  // ---- ፋይል: ማውጣት
  add('POST', '/api/export/backup', OWNER, async () => {
    db.meta.lastBackup = new Date().toISOString();
    await saveDb();
    return envelope('backup', { db });
  });

  add('POST', '/api/export/package', OWNER, async () => {
    const sellers = db.users.filter((u) => u.role === 'seller' && u.active);
    if (!sellers.length) throw bad('መጀመሪያ ቢያንስ አንድ ሻጭ በ «ተጠቃሚዎች» ገጽ ይፍጠሩ');
    return envelope('package', {
      users: sellers.map((u) => ({ id: u.id, name: u.name, username: u.username, role: 'seller', salt: u.salt, hash: u.hash, pv: u.pv || 0 })),
      products: db.products.filter((p) => p.active).map((p) => ({
        id: p.id, name: p.name, variant: p.variant, category: p.category, sku: p.sku, price: p.price, stock: p.stock, minStock: p.minStock,
      })),
    });
  });

  add('POST', '/api/export/sales', ANY, async ({ user, body }) => {
    const all = body.mode === 'all';
    const list = db.sales.filter((s) => !s.voided && (user.role === 'owner' || s.sellerId === user.id) && (all || !s.exported));
    if (!list.length) throw bad(all ? 'የሚወጣ ሽያጭ የለም' : 'አዲስ የሚወጣ ሽያጭ የለም። «ሁሉንም» ይሞክሩ።');
    for (const s of list) s.exported = true;
    await saveDb();
    list.sort((a, b) => a.ts - b.ts);
    return envelope('sales', {
      fromDevice: db.meta.deviceId,
      sales: list.map((s) => ({
        id: s.id, receiptNo: s.receiptNo, ts: s.ts, sellerId: s.sellerId, sellerName: s.sellerName,
        items: s.items.map((i) => ({ productId: i.productId, name: i.name, variant: i.variant, category: i.category, qty: i.qty, price: i.price })),
        discount: s.discount, paymentMethod: s.paymentMethod,
      })),
    });
  });

  // ---- ፋይል: ማስገባት
  add('POST', '/api/import/sales', OWNER, async ({ body, user }) => {
    checkEnvelope(body, 'sales');
    if (!Array.isArray(body.sales) || body.sales.length > 20000) throw bad('የሽያጭ ዝርዝሩ ትክክል አይደለም');
    const ids = new Set(db.sales.map((s) => s.id));
    const prods = new Map(db.products.map((p) => [p.id, p]));
    const r = { added: 0, dup: 0, invalid: 0, priceDiff: 0, unknownProduct: 0 };
    for (const raw of body.sales) {
      let s;
      try { s = sanitizeSale(raw); } catch { r.invalid++; continue; }
      if (ids.has(s.id)) { r.dup++; continue; }
      let diff = false, unknown = false;
      for (const it of s.items) {
        const p = prods.get(it.productId);
        if (!p) { unknown = true; continue; }
        it.cost = p.cost;
        if (p.price !== it.price) diff = true;
        p.stock = Math.max(0, p.stock - it.qty);
        logStock(p, -it.qty, 'sale', user, `ከሻጭ ፋይል ${s.receiptNo}`, s.id, s.date);
      }
      if (diff) r.priceDiff++;
      if (unknown) r.unknownProduct++;
      ids.add(s.id);
      db.sales.push(s);
      r.added++;
    }
    if (r.added) await saveDb();
    return r;
  });

  add('POST', '/api/import/package', null, async ({ body }) => {
    if (db.users.length > 0 && db.meta.mode !== 'seller') throw new HttpError(403, 'ይህ የባለቤት መሳሪያ ነው — ፓኬጅ ማስገባት አይቻልም');
    checkEnvelope(body, 'package');
    if (!Array.isArray(body.users) || !body.users.length || body.users.length > 200) throw bad('በፓኬጁ ውስጥ ሻጭ የለም');
    if (!Array.isArray(body.products) || body.products.length > 5000) throw bad('የምርት ዝርዝሩ ትክክል አይደለም');
    const users = body.users.map((u) => {
      if (!u || typeof u !== 'object' || u.role !== 'seller') throw bad('የሻጭ መረጃ ትክክል አይደለም');
      return {
        id: intNum(u.id, 'id', 1), name: reqStr(u.name, 'ስም', { max: 60 }), username: validUsername(u.username), role: 'seller',
        salt: hexStr(u.salt, 32, 'salt'), hash: hexStr(u.hash, 64, 'hash'), pv: intNum(u.pv || 0, 'pv', 0, 1e9),
        active: true, isMain: false, createdAt: new Date().toISOString(),
      };
    });
    const products = body.products.map((p) => {
      if (!p || typeof p !== 'object') throw bad('የምርት መረጃ ትክክል አይደለም');
      return {
        id: intNum(p.id, 'id', 1), name: reqStr(p.name, 'ስም', { max: 80 }), variant: optStr(p.variant, 'v', 40),
        category: reqStr(p.category, 'ምድብ', { max: 40 }), sku: optStr(p.sku, 'ኮድ', 40), price: money(p.price, 'ዋጋ'), cost: 0,
        stock: intNum(p.stock, 'ክምችት', 0, 1e6), minStock: intNum(p.minStock || 0, 'ዝቅተኛ', 0, 100000), active: true,
      };
    });
    db.users = users;
    db.products = products;
    db.settings.shopName = reqStr(body.shopName, 'የሱቅ ስም', { max: 60 });
    db.meta.mode = 'seller';
    await saveDb();
    return { users: users.length, products: products.length, shopName: db.settings.shopName };
  });

  add('POST', '/api/import/backup', null, async ({ body, token }) => {
    if (db.users.length > 0) {
      const u = authenticate(token);
      if (u.role !== 'owner' || db.meta.mode === 'seller') throw new HttpError(403, 'ፈቃድ የለዎትም');
    }
    checkEnvelope(body, 'backup');
    const b = body.db;
    if (!b || typeof b !== 'object' || !Array.isArray(b.users) || !Array.isArray(b.products) || !Array.isArray(b.sales)
      || !Array.isArray(b.stockLogs) || !b.meta || !b.settings) throw bad('የ backup ፋይሉ የተበላሸ ነው');
    if (!b.users.some((u) => u && u.role === 'owner' && u.active)) throw bad('በ backup ውስጥ የባለቤት መለያ የለም');
    if (b.meta.mode === 'seller') throw bad('ይህ የሻጭ መሳሪያ ዳታ ነው — የባለቤት backup ያስፈልጋል');
    const fresh = normalizeDb(b);
    fresh.meta.deviceId = randCode(3);
    fresh.meta.mode = 'owner';
    fresh.meta.lastBackup = new Date().toISOString();
    db = fresh;
    tz = Number.isFinite(db.settings.tzOffsetMin) ? db.settings.tzOffsetMin : 180;
    await saveDb();
    return { ok: true, users: db.users.length, products: db.products.length, sales: db.sales.length };
  });

  // ---------------------------------------------------------------- ጥያቄ ማስተናገጃ (አንድ በአንድ)
  async function run(method, url, body, token) {
    try {
      const u = new URL(url, 'http://local');
      const route = routes.find((r) => r.method === method && r.re.test(u.pathname));
      if (!route) throw new HttpError(404, 'አልተገኘም');
      const m = route.re.exec(u.pathname);
      const params = {};
      route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      let user = null;
      if (route.roles) {
        user = authenticate(token);
        if (!route.roles.includes(user.role)) throw new HttpError(403, 'ይህን ለማድረግ ፈቃድ የለዎትም');
      }
      const result = await route.handler({ params, query: Object.fromEntries(u.searchParams), body: body && typeof body === 'object' ? body : {}, user, token });
      return { status: 200, data: result === undefined ? { ok: true } : JSON.parse(JSON.stringify(result)) };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, data: { error: e.message } };
      console.error('ያልተጠበቀ ስህተት:', e);
      return { status: 500, data: { error: 'ስህተት ተፈጥሯል: ' + (e && e.message ? e.message : '') } };
    }
  }
  let queue = Promise.resolve();
  function handle(method, url, body, token) {
    const p = queue.then(() => run(method, url, body, token));
    queue = p.catch(() => {});
    return p;
  }

  async function init() {
    await loadDb();
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('sports-shop-db');
      channel.onmessage = () => { queue = queue.then(() => loadDb()).catch(() => {}); }; // ሌላ tab ዳታ ሲቀይር እንደገና ይጫናል
    }
  }
  const ready = init();
  ready.catch(() => {});

  App.local = { ready, handle };
})();
