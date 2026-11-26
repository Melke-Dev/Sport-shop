/* የጋራ መሳሪያዎች: API, ቅርጸት, modal, toast, print, CSV, chart */
(function () {
  'use strict';

  const App = (window.App = {
    state: { user: null, token: null, shopName: '', tz: 180, cart: [] },
    pages: {},
  });

  // ---------------------------------------------------------- መሰረታዊ
  App.esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  App.$ = (sel, root = document) => root.querySelector(sel);
  App.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  App.num = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  App.birr = (n) => App.num(n) + ' ብር';
  App.pname = (p) => (p.variant ? `${p.name} (${p.variant})` : p.name);

  App.PAY = { cash: 'ጥሬ ገንዘብ', telebirr: 'ቴሌብር', bank: 'ባንክ' };
  App.WEEKDAYS = ['እሁድ', 'ሰኞ', 'ማክሰኞ', 'ረቡዕ', 'ሐሙስ', 'ዓርብ', 'ቅዳሜ'];
  App.MONTHS = ['ጃንዋሪ', 'ፌብሩዋሪ', 'ማርች', 'ኤፕሪል', 'ሜይ', 'ጁን', 'ጁላይ', 'ኦገስት', 'ሴፕቴምበር', 'ኦክቶበር', 'ኖቬምበር', 'ዲሴምበር'];
  App.MONTHS_SHORT = ['ጃን', 'ፌብ', 'ማር', 'ኤፕ', 'ሜይ', 'ጁን', 'ጁላ', 'ኦገ', 'ሴፕ', 'ኦክ', 'ኖቬ', 'ዲሴ'];

  // ---------------------------------------------------------- ቀን (በሱቁ የሰዓት ዞን)
  const pad = (n) => String(n).padStart(2, '0');
  App.pad = pad;
  const shifted = (ms) => new Date(ms + App.state.tz * 60000);
  App.todayStr = () => {
    const d = shifted(Date.now());
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  };
  App.fmtDT = (iso) => {
    const d = shifted(Date.parse(iso));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  };
  App.fmtTime = (iso) => App.fmtDT(iso).slice(11);
  const parts = (s) => s.split('-').map(Number);
  const fmtYMD = (t) => `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  App.shiftDays = (s, n) => { const [y, m, d] = parts(s); return fmtYMD(new Date(Date.UTC(y, m - 1, d + n))); };
  App.shiftMonths = (s, n) => { const [y, m] = parts(s); return fmtYMD(new Date(Date.UTC(y, m - 1 + n, 1))); };
  App.shiftYears = (s, n) => { const [y] = parts(s); return fmtYMD(new Date(Date.UTC(y + n, 0, 1))); };
  App.weekday = (s) => { const [y, m, d] = parts(s); return App.WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };

  // ---------------------------------------------------------- API
  App.api = async function (method, url, body) {
    await App.local.ready;
    const r = await App.local.handle(method, url, body, App.state.token);
    if (r.status >= 400) {
      if (r.status === 401 && App.state.user && App.onUnauthorized) App.onUnauthorized();
      throw new Error((r.data && r.data.error) || 'ስህተት ተፈጥሯል');
    }
    return r.data;
  };

  // ---------------------------------------------------------- Toast / Modal
  App.toast = (msg, type = '') => {
    const box = document.getElementById('toasts');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3800);
  };

  App.modal = function ({ title, body, wide = false, onMount, onClose }) {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.innerHTML =
      `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">` +
      `<div class="modal-head"><h3>${App.esc(title)}</h3><button type="button" class="icon-btn" data-close aria-label="ዝጋ">×</button></div>` +
      `<div class="modal-body">${body}</div></div>`;
    document.body.appendChild(ov);
    let closed = false;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    function close() {
      if (closed) return;
      closed = true;
      ov.remove();
      document.removeEventListener('keydown', onKey);
      if (onClose) onClose();
    }
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
    ov.querySelector('[data-close]').addEventListener('click', close);
    const box = ov.querySelector('.modal-body');
    if (onMount) onMount(box, close);
    const first = box.querySelector('input:not([type=hidden]),select,textarea');
    if (first) first.focus();
    return close;
  };

  App.confirm = (message, okText = 'አዎ') =>
    new Promise((resolve) => {
      let answered = false;
      App.modal({
        title: 'ማረጋገጫ',
        body: `<p>${App.esc(message)}</p><div class="actions"><button type="button" class="btn" data-no>አይ</button><button type="button" class="btn danger" data-yes>${App.esc(okText)}</button></div>`,
        onMount(box, close) {
          App.$('[data-no]', box).addEventListener('click', close);
          App.$('[data-yes]', box).addEventListener('click', () => { answered = true; resolve(true); close(); });
        },
        onClose() { if (!answered) resolve(false); },
      });
    });

  // ---------------------------------------------------------- ፋይል ማስቀመጥ / ማጋራት
  const canShareFiles = () => {
    try {
      return typeof navigator !== 'undefined' && !!navigator.canShare &&
        navigator.canShare({ files: [new File(['x'], 'x.json', { type: 'application/json' })] });
    } catch { return false; }
  };
  App.canShare = canShareFiles;

  // share=true: የስልኩን "አጋራ" መስኮት ይከፍታል (WhatsApp, Telegram, Drive…)፤ ካልሆነ ወደ መሳሪያው ያወርዳል
  App.saveFile = async (filename, content, mime, { share = false } = {}) => {
    if (share && canShareFiles()) {
      try {
        await navigator.share({ files: [new File([content], filename, { type: mime })], title: filename });
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') return false;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return true;
  };

  App.readJsonFile = async (file) => {
    if (file.size > 60 * 1024 * 1024) throw new Error('ፋይሉ በጣም ትልቅ ነው');
    let text;
    try { text = await file.text(); } catch { throw new Error('ፋይሉን ማንበብ አልተቻለም'); }
    try { return JSON.parse(text); } catch { throw new Error('ይህ ትክክለኛ ፋይል አይደለም (JSON አይደለም)'); }
  };

  App.pickFile = (cb, accept = '.json,application/json', multiple = false) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.multiple = multiple;
    i.onchange = () => { if (i.files && i.files.length) cb(Array.from(i.files)); };
    i.click();
  };

  // ---------------------------------------------------------- CSV (Excel ላይ በአማርኛ ይከፈታል)
  App.csvText = (rows) => {
    const cell = (v) => {
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) v = "'" + v; // CSV formula injection መከላከያ
      v = String(v ?? '');
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
  };
  App.downloadCSV = (filename, rows, opts) => App.saveFile(filename, App.csvText(rows), 'text/csv;charset=utf-8', opts);

  // ---------------------------------------------------------- Bar chart (ያለ ውጫዊ library)
  App.barChart = (items, { value = 'revenue', label = (x) => x.label } = {}) => {
    const max = Math.max(1, ...items.map((i) => i[value]));
    const showVal = items.length <= 12;
    return `<div class="chart">${items
      .map((i) => {
        const h = i[value] > 0 ? Math.max(3, Math.round((i[value] / max) * 130)) : 2;
        const title = `${label(i)}: ${App.num(i[value])} ብር`;
        return `<div class="bar-col" title="${App.esc(title)}">
          <div class="bar-val">${showVal && i[value] > 0 ? App.num(i[value]) : ''}</div>
          <div class="bar ${i[value] > 0 ? '' : 'zero'}" style="height:${h}px"></div>
          <div class="bar-lbl">${App.esc(label(i))}</div></div>`;
      })
      .join('')}</div>`;
  };
})();
