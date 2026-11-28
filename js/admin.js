/* ዳሽቦርድ, ምርቶች, ሪፖርቶች, ተጠቃሚዎች, መለያ */
(function () {
  'use strict';
  const { $, $$, esc, num, birr, pname } = App;

  const stat = (label, value, cls = '') => `<div class="stat ${cls}"><div class="label">${label}</div><div class="value">${value}</div></div>`;
  const REASONS = { sale: 'ሽያጭ', void: 'ደረሰኝ ተሰረዘ', initial: 'መጀመሪያ ክምችት', adjust: 'ማስተካከያ' };

  // ======================================================== ዳሽቦርድ
  App.pages.dashboard = async function (view) {
    view.innerHTML = '<div class="loading">በመጫን ላይ…</div>';
    const d = await App.api('GET', '/api/dashboard');
    view.innerHTML = `
      <h2 class="sr">ዳሽቦርድ</h2>
      <section class="hero">
        <div class="hero-top">
          <div><div class="hello">ሰላም፣ ${esc(App.state.user.name)}</div><div class="hero-date">${esc(App.todayStr())} · ${esc(App.weekday(App.todayStr()))}</div></div>
          <a class="btn hero-cta" href="#/pos">${App.icon('pos', 18)} አዲስ ሽያጭ</a>
        </div>
        <div class="hero-body">
          <div><div class="hero-label">የዛሬ ገቢ</div><div class="hero-num"><span id="heroRev">${num(d.today.revenue)}</span><small>ብር</small></div></div>
          <div class="jersey"><b id="heroCnt">${d.today.count}</b><span>ሽያጮች</span></div>
        </div>
        <div class="hero-row">
          <div><b>${birr(d.today.profit)}</b><span>የዛሬ ትርፍ</span></div>
          <div><b>${num(d.today.itemsSold)}</b><span>የተሸጡ እቃዎች</span></div>
          <div><b>${birr(d.month.revenue)}</b><span>የወሩ ገቢ</span></div>
        </div>
      </section>
      <h3 class="section-title">በዚህ ወር</h3>
      <div class="cards">
        ${stat('ገቢ', birr(d.month.revenue), 'accent')}
        ${stat('ትርፍ', birr(d.month.profit), 'good')}
        ${stat('የሽያጭ ብዛት', d.month.count)}
        ${stat('አማካይ ሽያጭ', birr(d.month.avgSale))}
      </div>
      <div class="two-col">
        <section class="card">
          <h3>⚠ ክምችታቸው ያነሱ ምርቶች (${d.lowStock.length})</h3>
          ${d.lowStock.length ? `<div class="table-wrap"><table><thead><tr><th>ምርት</th><th class="num">ቀሪ</th><th class="num">ዝቅተኛ</th></tr></thead><tbody>
            ${d.lowStock.slice(0, 12).map((p) => `<tr><td>${esc(pname(p))}</td><td class="num">${p.stock <= 0 ? '<span class="badge void">አልቋል</span>' : `<span class="badge low">${p.stock}</span>`}</td><td class="num">${p.minStock}</td></tr>`).join('')}
          </tbody></table></div>${d.lowStock.length > 12 ? '<p class="muted">…እና ሌሎች። <a href="#/products">ሁሉንም ተመልከት</a></p>' : ''}`
            : '<div class="empty">ሁሉም ምርቶች በቂ ክምችት አላቸው ✓</div>'}
        </section>
        <section class="card">
          <h3>የቅርብ ጊዜ ሽያጮች</h3>
          ${d.recent.length ? `<div class="table-wrap"><table><tbody id="recent">
            ${d.recent.map((s) => `<tr class="clickable ${s.voided ? 'voided' : ''}" data-id="${s.id}"><td class="nowrap">${esc(App.fmtDT(s.date))}</td><td>${esc(s.sellerName)}</td><td class="num">${num(s.total)}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty">እስካሁን ሽያጭ የለም</div>'}
        </section>
      </div>`;
    App.countUp($('#heroRev', view), d.today.revenue);
    App.countUp($('#heroCnt', view), d.today.count, 600);
    const tb = $('#recent', view);
    if (tb) tb.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      const s = tr && d.recent.find((x) => x.id === Number(tr.dataset.id));
      if (s) App.showSale(s, true, () => App.pages.dashboard(view));
    });
  };

  // ======================================================== ምርቶች
  const DEFAULT_CATS = ['ማልያ', 'ቱታ', 'ቲሸርት', 'ጫማ', 'የውሃ ኮዳ', 'ኳስ', 'ቦርሳ', 'ሌላ'];

  function productForm(p, products, onSaved) {
    const isNew = !p;
    const cats = [...new Set([...DEFAULT_CATS, ...products.map((x) => x.category)])];
    const v = p || { name: '', variant: '', category: '', sku: '', price: '', cost: '', stock: '', minStock: 3 };
    App.modal({
      title: isNew ? 'አዲስ ምርት' : 'ምርት አርም',
      body: `<form id="pf" class="form-grid">
        <div class="field full"><label>የምርት ስም *</label><input name="name" value="${esc(v.name)}" maxlength="80" required placeholder="ለምሳሌ፦ የማንቸስተር ዩናይትድ ማልያ"></div>
        <div class="field"><label>መጠን / ቀለም</label><input name="variant" value="${esc(v.variant)}" maxlength="40" placeholder="ለምሳሌ፦ L ወይም 42"></div>
        <div class="field"><label>ምድብ *</label><input name="category" value="${esc(v.category)}" list="catlist" maxlength="40" required>
          <datalist id="catlist">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
        <div class="field"><label>የመሸጫ ዋጋ (ብር) *</label><input name="price" type="number" min="0" step="any" inputmode="decimal" value="${esc(v.price)}" required></div>
        <div class="field"><label>የግዢ ዋጋ (ብር) *</label><input name="cost" type="number" min="0" step="any" inputmode="decimal" value="${esc(v.cost)}" required></div>
        ${isNew ? `<div class="field"><label>መጀመሪያ ክምችት</label><input name="stock" type="number" min="0" step="1" inputmode="numeric" value="${esc(v.stock)}" placeholder="0"></div>` : ''}
        <div class="field"><label>ዝቅተኛ ክምችት (ማስጠንቀቂያ)</label><input name="minStock" type="number" min="0" step="1" inputmode="numeric" value="${esc(v.minStock)}"></div>
        <div class="field full"><label>ኮድ / ባርኮድ (አማራጭ)</label><input name="sku" value="${esc(v.sku)}" maxlength="40"></div>
        <div class="hint full">ጫማ ወይም ማልያ በተለያየ መጠን ካለ፣ ለእያንዳንዱ መጠን የራሱን ምርት ይመዝግቡ (ለምሳሌ ጫማ 41፣ ጫማ 42) — ክምችቱ በተናጠል ይቆጠራል።</div>
        <div class="actions full"><button type="button" class="btn" data-c>ተመለስ</button><button class="btn primary">${isNew ? 'መዝግብ' : 'አስቀምጥ'}</button></div>
      </form>`,
      onMount(box, close) {
        $('[data-c]', box).addEventListener('click', close);
        $('#pf', box).addEventListener('submit', async (e) => {
          e.preventDefault();
          const body = Object.fromEntries(new FormData(e.target));
          const btn = $('button.primary', box);
          btn.disabled = true;
          try {
            await App.api(isNew ? 'POST' : 'PUT', isNew ? '/api/products' : `/api/products/${p.id}`, body);
            App.toast('ተቀምጧል ✓', 'ok');
            close();
            onSaved();
          } catch (err) {
            App.toast(err.message, 'err');
            btn.disabled = false;
          }
        });
      },
    });
  }

  function stockModal(p, onDone) {
    App.modal({
      title: `ክምችት: ${pname(p)}`,
      wide: true,
      body: `<p>አሁን ያለ ክምችት: <b id="cur">${p.stock}</b></p>
        <form id="sf" class="form-grid">
          <div class="field"><label>ለውጥ (+ ለመጨመር፣ − ለመቀነስ) *</label><input name="change" type="number" step="1" required inputmode="numeric" placeholder="ለምሳሌ፦ 10 ወይም -2"></div>
          <div class="field"><label>ምክንያት</label><select name="reason">
            <option>አዲስ እቃ ገባ</option><option>ተበላሸ / ጠፋ</option><option>የቆጠራ ማስተካከያ</option><option>ደንበኛ መለሰ</option><option>ሌላ</option></select></div>
          <div class="field full"><label>ማስታወሻ (አማራጭ)</label><input name="note" maxlength="200"></div>
          <div class="actions full"><button type="button" class="btn" data-c>ዝጋ</button><button class="btn primary">አስቀምጥ</button></div>
        </form>
        <h3>የቅርብ ጊዜ እንቅስቃሴ</h3>
        <div class="table-wrap"><table><thead><tr><th>ቀን</th><th class="num">ለውጥ</th><th class="num">ቀሪ</th><th>ምክንያት</th><th>በማን</th></tr></thead><tbody id="log"><tr><td colspan="5" class="empty">በመጫን ላይ…</td></tr></tbody></table></div>`,
      onMount(box, close) {
        const loadLog = async () => {
          try {
            const logs = await App.api('GET', `/api/products/${p.id}/log`);
            $('#log', box).innerHTML = logs.length
              ? logs.map((l) => `<tr><td class="nowrap">${esc(App.fmtDT(l.date))}</td><td class="num">${l.change > 0 ? '+' : ''}${l.change}</td><td class="num">${l.balance}</td><td>${esc(REASONS[l.reason] || l.reason)}${l.note ? ' — ' + esc(l.note) : ''}</td><td>${esc(l.byName)}</td></tr>`).join('')
              : '<tr><td colspan="5" class="empty">እንቅስቃሴ የለም</td></tr>';
          } catch { /* ችላ */ }
        };
        $('[data-c]', box).addEventListener('click', close);
        $('#sf', box).addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = $('button.primary', box);
          btn.disabled = true;
          try {
            const r = await App.api('POST', `/api/products/${p.id}/stock`, Object.fromEntries(new FormData(e.target)));
            p.stock = r.stock;
            $('#cur', box).textContent = r.stock;
            e.target.reset();
            App.toast('ክምችቱ ተስተካክሏል ✓', 'ok');
            loadLog();
          } catch (err) {
            App.toast(err.message, 'err');
          } finally {
            btn.disabled = false;
          }
        });
        loadLog();
      },
      onClose: onDone,
    });
  }

  App.pages.products = async function (view) {
    view.innerHTML = '<div class="loading">በመጫን ላይ…</div>';
    let products = await App.api('GET', '/api/products');
    const f = { q: '', cat: '', inactive: false };

    view.innerHTML = `
      <div class="page-head"><h2>ምርቶች</h2><button class="btn primary" id="add">+ አዲስ ምርት</button></div>
      <div class="cards" id="sum"></div>
      <div class="filters">
        <div class="grow"><label>ፈልግ</label><input id="q" type="search" placeholder="ስም፣ መጠን፣ ኮድ…"></div>
        <div><label>ምድብ</label><select id="cat"></select></div>
        <div class="checkline" style="flex:0 0 auto;min-width:0"><input type="checkbox" id="inact"><label for="inact">የተቋረጡትንም አሳይ</label></div>
      </div>
      <div class="card flush"><div class="table-wrap"><table class="stack">
        <thead><tr><th>ምርት</th><th>ምድብ</th><th class="num">መሸጫ</th><th class="num">ግዢ</th><th class="num">ትርፍ/እቃ</th><th class="num">ክምችት</th><th></th></tr></thead>
        <tbody id="rows"></tbody></table></div></div>`;

    async function reload() {
      products = await App.api('GET', '/api/products');
      render();
    }

    function render() {
      const act = products.filter((p) => p.active);
      const stockValue = act.reduce((a, p) => a + p.cost * p.stock, 0);
      const lowCount = act.filter((p) => p.stock <= p.minStock).length;
      $('#sum', view).innerHTML =
        stat('የምርት ዓይነቶች', act.length) +
        stat('ጠቅላላ እቃዎች (ብዛት)', num(act.reduce((a, p) => a + p.stock, 0))) +
        stat('የክምችት ዋጋ (በግዢ)', birr(stockValue)) +
        stat('ክምችታቸው ያነሱ', lowCount, lowCount ? 'accent' : '');

      const cats = [...new Set(products.map((p) => p.category))].sort();
      const sel = $('#cat', view);
      sel.innerHTML = `<option value="">ሁሉም</option>` + cats.map((c) => `<option ${f.cat === c ? 'selected' : ''} value="${esc(c)}">${esc(c)}</option>`).join('');

      const q = f.q.trim().toLowerCase();
      const list = products.filter((p) => {
        if (!p.active && !f.inactive) return false;
        if (f.cat && p.category !== f.cat) return false;
        return !q || [p.name, p.variant, p.sku, p.category].some((x) => (x || '').toLowerCase().includes(q));
      });
      $('#rows', view).innerHTML = list.length
        ? list.map((p) => `<tr style="${p.active ? '' : 'opacity:.55'}">
            <td class="title-cell"><span><b>${esc(p.name)}</b>${p.variant ? ` <span class="muted">(${esc(p.variant)})</span>` : ''}${p.sku ? `<br><small class="muted">${esc(p.sku)}</small>` : ''}${p.active ? '' : ' <span class="badge off">ተቋርጧል</span>'}</span></td>
            <td data-label="ምድብ">${esc(p.category)}</td>
            <td class="num" data-label="መሸጫ">${num(p.price)}</td>
            <td class="num" data-label="ግዢ">${num(p.cost)}</td>
            <td class="num" data-label="ትርፍ/እቃ">${num(p.price - p.cost)}</td>
            <td class="num" data-label="ክምችት">${p.stock <= 0 ? '<span class="badge void">አልቋል</span>' : p.stock <= p.minStock ? `<span class="badge low">${p.stock}</span>` : p.stock}</td>
            <td class="nowrap actions-cell">
              <button class="btn small" data-act="stock" data-id="${p.id}">ክምችት</button>
              <button class="btn small" data-act="edit" data-id="${p.id}">አርም</button>
              <button class="btn small" data-act="toggle" data-id="${p.id}">${p.active ? 'አቋርጥ' : 'መልስ'}</button>
            </td></tr>`).join('')
        : '<tr><td colspan="7" class="empty">ምንም ምርት የለም። «+ አዲስ ምርት» ን ይጫኑ።</td></tr>';
    }

    $('#add', view).addEventListener('click', () => productForm(null, products, reload));
    $('#q', view).addEventListener('input', (e) => { f.q = e.target.value; render(); });
    $('#cat', view).addEventListener('change', (e) => { f.cat = e.target.value; render(); });
    $('#inact', view).addEventListener('change', (e) => { f.inactive = e.target.checked; render(); });
    $('#rows', view).addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const p = products.find((x) => x.id === Number(b.dataset.id));
      if (!p) return;
      if (b.dataset.act === 'edit') productForm(p, products, reload);
      else if (b.dataset.act === 'stock') stockModal(p, reload);
      else if (b.dataset.act === 'toggle') {
        const msg = p.active ? `"${pname(p)}" ከሽያጭ ዝርዝር ይወጣል (የድሮ ሽያጮች ይቀራሉ)። ይቀጥሉ?` : `"${pname(p)}" ወደ ሽያጭ ዝርዝር ይመለሳል። ይቀጥሉ?`;
        if (!(await App.confirm(msg))) return;
        try { await App.api('PUT', `/api/products/${p.id}`, { active: !p.active }); reload(); } catch (err) { App.toast(err.message, 'err'); }
      }
    });
    render();
  };

  // ======================================================== ሪፖርቶች
  const PERIODS = { daily: 'ዕለታዊ', weekly: 'ሳምንታዊ', monthly: 'ወርሃዊ', yearly: 'አመታዊ' };

  function periodLabel(period, r) {
    const [y, m] = r.from.split('-').map(Number);
    if (period === 'daily') return `${r.from} (${App.weekday(r.from)})`;
    if (period === 'weekly') return `${r.from} — ${r.to}`;
    if (period === 'monthly') return `${App.MONTHS[m - 1]} ${y}`;
    return String(y);
  }
  function seriesLabeler(period) {
    return (i) => {
      if (period === 'daily') return i.label.slice(0, 2);
      if (period === 'weekly') return App.weekday(i.label);
      if (period === 'yearly') return App.MONTHS_SHORT[Number(i.label) - 1];
      return i.label;
    };
  }
  const CHART_TITLE = { daily: 'በሰዓት', weekly: 'በቀን', monthly: 'በቀን', yearly: 'በወር' };

  App.pages.reports = async function (view) {
    let period = 'daily';
    let date = App.todayStr();
    let rep = null;

    view.innerHTML = `
      <div class="page-head"><h2>ሪፖርቶች</h2>
        <div class="btn-row"><button class="btn primary" id="pdf">${App.icon("file",18)} PDF ሪፖርት</button></div></div>
      <div class="seg" id="seg">${Object.entries(PERIODS).map(([k, v]) => `<button data-p="${k}" class="${k === period ? 'active' : ''}">${v}</button>`).join('')}</div>
      <div class="period-nav">
        <button class="btn" id="prev" aria-label="ቀዳሚ">‹</button>
        <input type="date" id="date" value="${date}">
        <button class="btn" id="next" aria-label="ቀጣይ">›</button>
        <button class="btn small" id="now">ዛሬ</button>
        <span class="period-label" id="plabel"></span>
      </div>
      <div id="rep"><div class="loading">በመጫን ላይ…</div></div>`;

    function table(head, rows, empty = 'ዳታ የለም') {
      return rows.length
        ? `<div class="table-wrap"><table><thead><tr>${head.map((h, i) => `<th class="${i ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
        : `<div class="empty">${empty}</div>`;
    }

    function render() {
      const s = rep.summary;
      $('#plabel', view).textContent = periodLabel(period, rep);
      const maxCat = Math.max(1, ...rep.byCategory.map((c) => c.revenue));
      $('#rep', view).innerHTML = `
        <div class="cards">
          ${stat('ጠቅላላ ገቢ', birr(s.revenue), 'accent')}
          ${stat('ትርፍ', birr(s.profit), 'good')}
          ${stat('የሽያጭ ብዛት', s.count)}
          ${stat('የተሸጡ እቃዎች', s.itemsSold)}
          ${stat('አማካይ ሽያጭ', birr(s.avgSale))}
          ${stat('የተሰጠ ቅናሽ', birr(s.discount))}
          ${stat('የተሰረዙ ደረሰኞች', `${s.voidedCount}${s.voidedCount ? ' (' + birr(s.voidedAmount) + ')' : ''}`)}
        </div>
        <section class="card" style="margin-bottom:16px"><h3>ገቢ ${CHART_TITLE[period]}</h3>${App.barChart(rep.series, { label: seriesLabeler(period) })}</section>
        <div class="two-col">
          <section class="card"><h3>ምርጥ ተሸጭ ምርቶች</h3>
            ${table(['ምርት', 'ብዛት', 'ገቢ', 'ትርፍ'], rep.topProducts.slice(0, 10).map((p) => `<tr><td>${esc(pname(p))}</td><td class="num">${p.qty}</td><td class="num">${num(p.revenue)}</td><td class="num">${num(p.profit)}</td></tr>`))}</section>
          <section class="card"><h3>በሻጭ</h3>
            ${table(['ሻጭ', 'ሽያጭ', 'ገቢ'], rep.bySeller.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${x.count}</td><td class="num">${num(x.revenue)}</td></tr>`))}
            <h3 style="margin-top:16px">በክፍያ ዘዴ</h3>
            ${table(['ዘዴ', 'ሽያጭ', 'ገቢ'], rep.byPayment.map((x) => `<tr><td>${esc(App.PAY[x.method] || x.method)}</td><td class="num">${x.count}</td><td class="num">${num(x.revenue)}</td></tr>`))}</section>
        </div>
        <section class="card"><h3>በምድብ</h3>
          ${table(['ምድብ', 'ብዛት', 'ገቢ', 'ትርፍ'], rep.byCategory.map((c) => `<tr><td>${esc(c.category)}<div class="bar-h" style="width:${Math.round((c.revenue / maxCat) * 100)}%"></div></td><td class="num">${c.qty}</td><td class="num">${num(c.revenue)}</td><td class="num">${num(c.profit)}</td></tr>`))}</section>`;
    }

    async function load() {
      $('#rep', view).innerHTML = '<div class="loading">በመጫን ላይ…</div>';
      try {
        rep = await App.api('GET', `/api/reports?period=${period}&date=${date}`);
        render();
      } catch (e) {
        $('#rep', view).innerHTML = `<div class="card error-box">${esc(e.message)}</div>`;
      }
    }

    function step(dir) {
      if (period === 'daily') date = App.shiftDays(date, dir);
      else if (period === 'weekly') date = App.shiftDays(date, 7 * dir);
      else if (period === 'monthly') date = App.shiftMonths(date, dir);
      else date = App.shiftYears(date, dir);
      $('#date', view).value = date;
      load();
    }

    $('#seg', view).addEventListener('click', (e) => {
      const b = e.target.closest('button[data-p]');
      if (!b) return;
      period = b.dataset.p;
      $$('#seg button', view).forEach((x) => x.classList.toggle('active', x === b));
      load();
    });
    $('#date', view).addEventListener('change', (e) => { if (e.target.value) { date = e.target.value; load(); } });
    $('#prev', view).addEventListener('click', () => step(-1));
    $('#next', view).addEventListener('click', () => step(1));
    $('#now', view).addEventListener('click', () => { date = App.todayStr(); $('#date', view).value = date; load(); });
    $('#pdf', view).addEventListener('click', () => { if (rep) App.pdfReport(period, rep); });
    load();
  };

  // ======================================================== ተጠቃሚዎች
  function userForm(u, onSaved) {
    const isNew = !u;
    const me = App.state.user;
    const locked = u && (u.isMain || u.id === me.id);
    App.modal({
      title: isNew ? 'አዲስ ተጠቃሚ' : `አርም: ${u.name}`,
      body: `<form id="uf">
        <div class="field"><label>ሙሉ ስም *</label><input name="name" value="${esc(u ? u.name : '')}" maxlength="60" required></div>
        ${isNew ? `<div class="field"><label>የተጠቃሚ ስም (ለመግቢያ) *</label><input name="username" maxlength="30" required autocomplete="off" placeholder="እንግሊዝኛ ፊደል/ቁጥር፣ ለምሳሌ: abebe">
          <div class="hint">ቢያንስ 3 ፊደል። a-z, 0-9, . _ -</div></div>` : `<div class="field"><label>የተጠቃሚ ስም</label><input value="${esc(u.username)}" disabled></div>`}
        <div class="field"><label>ሚና *</label>
          <select name="role" ${locked ? 'disabled' : ''}>
            <option value="seller" ${u && u.role === 'seller' ? 'selected' : ''}>ሻጭ (ሽያጭ ብቻ ይመዘግባል)</option>
            <option value="owner" ${u && u.role === 'owner' ? 'selected' : ''}>ባለቤት (ሁሉንም ይቆጣጠራል)</option>
          </select></div>
        <div class="field"><label>${isNew ? 'የይለፍ ቃል *' : 'አዲስ የይለፍ ቃል (ለመቀየር ብቻ)'}</label>
          <input name="password" type="password" ${isNew ? 'required' : ''} minlength="6" autocomplete="new-password"><div class="hint">ቢያንስ 6 ፊደል/ቁጥር</div></div>
        ${!isNew ? `<div class="field checkline"><input type="checkbox" id="act" name="active" ${u.active ? 'checked' : ''} ${locked ? 'disabled' : ''}><label for="act">መለያው ንቁ ነው (መግባት ይችላል)</label></div>` : ''}
        <div class="actions"><button type="button" class="btn" data-c>ተመለስ</button><button class="btn primary">${isNew ? 'ፍጠር' : 'አስቀምጥ'}</button></div>
      </form>`,
      onMount(box, close) {
        $('[data-c]', box).addEventListener('click', close);
        $('#uf', box).addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const body = { name: fd.get('name') };
          if (fd.get('password')) body.password = fd.get('password');
          if (isNew) { body.username = fd.get('username'); body.role = fd.get('role'); }
          else if (!locked) { body.role = fd.get('role'); body.active = $('#act', box).checked; }
          const btn = $('button.primary', box);
          btn.disabled = true;
          try {
            await App.api(isNew ? 'POST' : 'PUT', isNew ? '/api/users' : `/api/users/${u.id}`, body);
            App.toast('ተቀምጧል ✓', 'ok');
            close();
            onSaved();
          } catch (err) {
            App.toast(err.message, 'err');
            btn.disabled = false;
          }
        });
      },
    });
  }

  App.pages.users = async function (view) {
    view.innerHTML = '<div class="loading">በመጫን ላይ…</div>';
    let users = await App.api('GET', '/api/users');
    view.innerHTML = `
      <div class="page-head"><h2>ተጠቃሚዎች</h2><button class="btn primary" id="add">+ አዲስ ተጠቃሚ</button></div>
      <div class="card flush"><div class="table-wrap"><table class="stack">
        <thead><tr><th>ስም</th><th>የተጠቃሚ ስም</th><th>ሚና</th><th>ሁኔታ</th><th></th></tr></thead>
        <tbody id="rows"></tbody></table></div></div>`;
    function render() {
      $('#rows', view).innerHTML = users.map((u) => `<tr>
        <td class="title-cell"><span><b>${esc(u.name)}</b>${u.isMain ? ' <span class="badge ok">ዋና ባለቤት</span>' : ''}</span></td>
        <td data-label="የተጠቃሚ ስም">${esc(u.username)}</td>
        <td data-label="ሚና"><span class="badge ${u.role}">${u.role === 'owner' ? 'ባለቤት' : 'ሻጭ'}</span></td>
        <td data-label="ሁኔታ">${u.active ? '<span class="badge ok">ንቁ</span>' : '<span class="badge off">ታግዷል</span>'}</td>
        <td class="right actions-cell"><button class="btn small" data-id="${u.id}">አርም</button></td></tr>`).join('');
    }
    async function reload() { users = await App.api('GET', '/api/users'); render(); }
    $('#add', view).addEventListener('click', () => userForm(null, reload));
    $('#rows', view).addEventListener('click', (e) => {
      const b = e.target.closest('button[data-id]');
      const u = b && users.find((x) => x.id === Number(b.dataset.id));
      if (u) userForm(u, reload);
    });
    render();
  };

  // ======================================================== መለያዬ
  App.pages.account = function (view) {
    const u = App.state.user;
    const owner = u.role === 'owner';
    view.innerHTML = `
      <h2>መለያዬ</h2>
      <div class="two-col">
        <section class="card">
          <h3>መረጃ</h3>
          <p><b>${esc(u.name)}</b><br><span class="muted">የተጠቃሚ ስም: ${esc(u.username)}</span><br>
          <span class="badge ${u.role}">${owner ? 'ባለቤት' : 'ሻጭ'}</span></p>
          ${owner ? `<form id="sn"><div class="field"><label>የሱቅ ስም</label><input name="shopName" value="${esc(App.state.shopName)}" maxlength="60" required></div>
            <button class="btn">የሱቅ ስም አስቀምጥ</button></form>` : ''}
        </section>
        <section class="card">
          <h3>የይለፍ ቃል ቀይር</h3>
          <form id="pw">
            <div class="field"><label>አሁን ያለው የይለፍ ቃል</label><input name="current" type="password" required autocomplete="current-password"></div>
            <div class="field"><label>አዲስ የይለፍ ቃል</label><input name="next" type="password" minlength="6" required autocomplete="new-password"></div>
            <div class="field"><label>አዲሱን ድገም</label><input name="again" type="password" minlength="6" required autocomplete="new-password"></div>
            <button class="btn primary">ቀይር</button>
          </form>
        </section>
      </div>`;
    $('#pw', view).addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      if (fd.get('next') !== fd.get('again')) return App.toast('አዲሶቹ የይለፍ ቃሎች አይመሳሰሉም', 'err');
      try {
        const r = await App.api('POST', '/api/change-password', { current: fd.get('current'), next: fd.get('next') });
        App.state.token = r.token;
        try { localStorage.setItem('token', r.token); } catch { /* ችላ */ }
        e.target.reset();
        App.toast('የይለፍ ቃል ተቀይሯል ✓', 'ok');
      } catch (err) { App.toast(err.message, 'err'); }
    });
    const sn = $('#sn', view);
    if (sn) sn.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await App.api('PUT', '/api/settings', { shopName: new FormData(e.target).get('shopName') });
        App.state.shopName = r.shopName;
        document.title = r.shopName;
        $$('.side-name, .top-brand span').forEach((el) => { el.textContent = r.shopName; });
        App.toast('ተቀምጧል ✓', 'ok');
      } catch (err) { App.toast(err.message, 'err'); }
    });
  };
})();
