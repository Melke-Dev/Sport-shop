/* የሽያጭ ገጽ (POS) + የሽያጭ ታሪክ */
(function () {
  'use strict';
  const { $, $$, esc, num, birr, pname } = App;

  // ======================================================== ደረሰኝ ዝርዝር / ማተም / መሰረዝ
  App.showSale = function (s, owner, onChange) {
    const rows = s.items
      .map((i) => `<tr><td>${esc(pname(i))}</td><td class="num">${num(i.qty)}</td><td class="num">${num(i.price)}</td><td class="num">${num(i.qty * i.price)}</td></tr>`)
      .join('');
    const voidInfo = s.voided
      ? `<div class="login-msg">ይህ ደረሰኝ ተሰርዟል${owner && s.voidReason ? ': ' + esc(s.voidReason) + ' (' + esc(s.voidedByName || '') + ')' : ''}</div>`
      : '';
    App.modal({
      title: `ሽያጭ ${s.receiptNo}`,
      wide: true,
      body: `<div class="muted" style="margin-bottom:10px">${esc(App.fmtDT(s.date))} · ሻጭ: ${esc(s.sellerName)} · ${esc(App.PAY[s.paymentMethod] || '')}</div>
        ${voidInfo}
        <div class="table-wrap"><table>
          <thead><tr><th>ምርት</th><th class="num">ብዛት</th><th class="num">ዋጋ</th><th class="num">ድምር</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>
        <div class="totals">
          <div class="row"><span>ድምር</span><span>${birr(s.subtotal)}</span></div>
          ${s.discount > 0 ? `<div class="row"><span>ቅናሽ</span><span>-${birr(s.discount)}</span></div>` : ''}
          <div class="row grand"><span>ጠቅላላ</span><span>${birr(s.total)}</span></div>
          ${owner && s.profit !== undefined ? `<div class="row muted"><span>ትርፍ</span><span>${birr(s.profit)}</span></div>` : ''}
        </div>
        <div class="actions">
          ${owner && !s.voided ? '<button type="button" class="btn danger" data-void>ደረሰኙን ሰርዝ</button>' : ''}
          <button type="button" class="btn" data-close3>ዝጋ</button>
        </div>`,
      onMount(box, close) {
        $('[data-close3]', box).addEventListener('click', close);
        const v = $('[data-void]', box);
        if (v) v.addEventListener('click', () => { close(); askVoid(s, onChange); });
      },
    });
  };

  function askVoid(s, onChange) {
    App.modal({
      title: `ደረሰኝ ${s.receiptNo} ሰርዝ`,
      body: `<p class="muted">የተሸጡት እቃዎች ወደ ክምችት ይመለሳሉ፤ ደረሰኙም ከሪፖርት ይወጣል።</p>
        <form id="vf"><div class="field"><label>የመሰረዝ ምክንያት *</label><textarea name="reason" rows="2" maxlength="200" required></textarea></div>
        <div class="actions"><button type="button" class="btn" data-close2>ተመለስ</button><button class="btn danger">ሰርዝ</button></div></form>`,
      onMount(box, close) {
        $('[data-close2]', box).addEventListener('click', close);
        $('#vf', box).addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = $('button.danger', box);
          btn.disabled = true;
          try {
            await App.api('POST', `/api/sales/${s.id}/void`, { reason: new FormData(e.target).get('reason') });
            App.toast('ደረሰኙ ተሰርዟል', 'ok');
            close();
            if (onChange) onChange();
          } catch (err) {
            App.toast(err.message, 'err');
            btn.disabled = false;
          }
        });
      },
    });
  }

  // ======================================================== የሽያጭ ገጽ (POS)
  App.pages.pos = async function (view) {
    view.innerHTML = '<div class="loading">በመጫን ላይ…</div>';
    let products = await App.api('GET', '/api/products');
    let search = '';
    let cat = '';
    let busy = false;

    view.innerHTML = `
      <div class="pos">
        <section>
          <div class="searchbox">${App.icon('search', 20)}<input id="q" type="search" placeholder="ምርት ፈልግ (ስም፣ መጠን፣ ኮድ)…" autocomplete="off"></div>
          <div class="chips" id="cats"></div>
          <div class="grid" id="grid"></div>
        </section>
        <aside class="pos-cart" id="cart">
          <div class="cart-head"><h3>${App.icon('cart', 22)}<span>የሽያጭ ጋሪ</span><span class="cart-count" id="ccount">0</span></h3>
            <button type="button" class="icon-btn cart-close" id="cclose" aria-label="ዝጋ">×</button></div>
          <div class="cart-lines" id="lines"></div>
          <div class="cart-foot">
          <div class="totals">
            <div class="row"><span>ድምር</span><span id="subtotal">0</span></div>
            <div class="row"><span>ቅናሽ (ብር)</span><span><input id="disc" type="number" min="0" step="any" inputmode="decimal" style="width:110px;text-align:right" placeholder="0"></span></div>
            <div class="row grand"><span>ጠቅላላ</span><span id="total">0 ብር</span></div>
          </div>
          <div>
            <div class="field"><label>የክፍያ ዘዴ</label>
              <select id="pay">${Object.entries(App.PAY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
          </div>
          <button class="btn primary big" id="checkout">ሽያጩን መዝግብ</button>
          <button class="btn small ghost" id="clear" style="margin-top:8px">ጋሪውን አጽዳ</button>
          </div>
        </aside>
      </div>
      <div class="cart-backdrop" id="cback"></div>
      <button type="button" class="cart-fab" id="cfab"><span class="fab-l">${App.icon('cart', 22)}<span id="fabn">0 እቃ</span></span><span class="fab-r" id="fabt">0 ብር</span></button>`;

    const pmap = () => new Map(products.map((p) => [p.id, p]));

    function sanitizeCart() {
      const m = pmap();
      App.state.cart = App.state.cart
        .map((c) => ({ productId: c.productId, qty: Math.min(c.qty, (m.get(c.productId) || {}).stock || 0) }))
        .filter((c) => c.qty > 0);
    }

    function openCart() { $('#cart', view).classList.add('open'); $('#cback', view).classList.add('open'); }
    function closeCart() { const c = $('#cart', view); if (c) c.classList.remove('open'); const b = $('#cback', view); if (b) b.classList.remove('open'); }

    function renderCats() {
      const cats = [...new Set(products.map((p) => p.category))].sort();
      $('#cats', view).innerHTML =
        `<button class="chip ${cat === '' ? 'active' : ''}" data-cat="">ሁሉም</button>` +
        cats.map((c) => `<button class="chip ${cat === c ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
    }

    function renderGrid() {
      const s = search.trim().toLowerCase();
      const list = products.filter((p) => {
        if (cat && p.category !== cat) return false;
        if (!s) return true;
        return [p.name, p.variant, p.sku, p.category].some((x) => (x || '').toLowerCase().includes(s));
      });
      $('#grid', view).innerHTML = list.length
        ? list.map((p) => `<button class="pcard ${p.stock > 0 && p.stock <= p.minStock ? 'low' : ''}" data-id="${p.id}" ${p.stock <= 0 ? 'disabled' : ''}>
            <span class="pcat">${esc(p.category)}</span>
            <span class="pname">${esc(p.name)}</span>
            ${p.variant ? `<span class="pvar">${esc(p.variant)}</span>` : ''}
            <span class="pfoot"><span class="pprice">${num(p.price)}<small>ብር</small></span>
            <span class="pstock">${p.stock <= 0 ? 'አልቋል' : 'ቀሪ ' + p.stock}</span></span>
          </button>`).join('')
        : '<div class="empty" style="grid-column:1/-1">ምንም ምርት አልተገኘም</div>';
    }

    function cartTotals() {
      const m = pmap();
      const subtotal = App.state.cart.reduce((a, c) => a + (m.get(c.productId)?.price || 0) * c.qty, 0);
      const disc = Number($('#disc', view).value) || 0;
      return { subtotal, disc, total: subtotal - disc };
    }

    function updateTotals() {
      const t = cartTotals();
      $('#subtotal', view).textContent = num(t.subtotal);
      const totalEl = $('#total', view);
      totalEl.textContent = num(Math.max(0, t.total)) + ' ብር';
      totalEl.style.color = t.disc < 0 || t.disc > t.subtotal ? 'var(--track-d)' : '';
      const n = App.state.cart.reduce((a, c) => a + c.qty, 0);
      $('#ccount', view).textContent = n;
      $('#fabn', view).textContent = n + ' እቃ';
      $('#fabt', view).textContent = num(Math.max(0, t.total)) + ' ብር';
      $('#cfab', view).classList.toggle('show', n > 0);
      if (!n) closeCart();
    }

    function renderCart() {
      sanitizeCart();
      const m = pmap();
      const el = $('#lines', view);
      el.innerHTML = App.state.cart.length
        ? App.state.cart.map((c) => {
            const p = m.get(c.productId);
            return `<div class="cline">
              <div class="cn">${esc(p.name)}${p.variant ? ` <small>(${esc(p.variant)})</small>` : ''}<br><small>${num(p.price)} ብር</small></div>
              <div class="ct">${num(p.price * c.qty)}</div>
              <div class="qty">
                <button type="button" data-act="dec" data-id="${p.id}">−</button>
                <input type="number" min="1" max="${p.stock}" value="${c.qty}" data-act="set" data-id="${p.id}" inputmode="numeric">
                <button type="button" data-act="inc" data-id="${p.id}">+</button>
              </div>
              <div class="right"><button type="button" class="rm" data-act="rm" data-id="${p.id}">አስወግድ</button></div>
            </div>`;
          }).join('')
        : '<div class="empty">ጋሪው ባዶ ነው። ምርት ይምረጡ።</div>';
      updateTotals();
    }

    function addToCart(id) {
      const p = pmap().get(id);
      if (!p) return;
      const line = App.state.cart.find((c) => c.productId === id);
      const have = line ? line.qty : 0;
      if (have + 1 > p.stock) return App.toast(`"${p.name}" ክምችት ${p.stock} ብቻ ነው`, 'err');
      if (line) line.qty++;
      else App.state.cart.push({ productId: id, qty: 1 });
      renderCart();
    }

    function setQty(id, qty) {
      const p = pmap().get(id);
      const line = App.state.cart.find((c) => c.productId === id);
      if (!p || !line) return;
      if (!Number.isInteger(qty) || qty < 1) qty = 1;
      if (qty > p.stock) { qty = p.stock; App.toast(`ክምችት ${p.stock} ብቻ ነው`, 'err'); }
      line.qty = qty;
      renderCart();
    }

    async function checkout() {
      if (busy) return;
      if (!App.state.cart.length) return App.toast('መጀመሪያ ምርት ይምረጡ', 'err');
      const t = cartTotals();
      if (t.disc < 0 || t.disc > t.subtotal) return App.toast('ቅናሹ ትክክል አይደለም', 'err');
      busy = true;
      const btn = $('#checkout', view);
      btn.disabled = true;
      try {
        const sale = await App.api('POST', '/api/sales', {
          items: App.state.cart.map((c) => ({ productId: c.productId, qty: c.qty })),
          discount: t.disc,
          paymentMethod: $('#pay', view).value,
        });
        App.state.cart = [];
        $('#disc', view).value = '';
        App.toast(`ሽያጩ ተመዝግቧል ✓ — ${birr(sale.total)}`, 'ok');
        products = await App.api('GET', '/api/products');
        renderGrid(); renderCats(); renderCart();
      } catch (e) {
        App.toast(e.message, 'err');
        try { products = await App.api('GET', '/api/products'); renderGrid(); renderCart(); } catch { /* ችላ */ }
      } finally {
        busy = false;
        btn.disabled = false;
      }
    }

    // ---- events
    $('#q', view).addEventListener('input', (e) => { search = e.target.value; renderGrid(); });
    $('#cats', view).addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      cat = b.dataset.cat;
      renderCats(); renderGrid();
    });
    $('#grid', view).addEventListener('click', (e) => {
      const b = e.target.closest('.pcard');
      if (b && !b.disabled) addToCart(Number(b.dataset.id));
    });
    $('#lines', view).addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const id = Number(b.dataset.id);
      const line = App.state.cart.find((c) => c.productId === id);
      if (!line) return;
      if (b.dataset.act === 'inc') addToCart(id);
      else if (b.dataset.act === 'dec') { if (line.qty <= 1) App.state.cart = App.state.cart.filter((c) => c !== line); else line.qty--; renderCart(); }
      else if (b.dataset.act === 'rm') { App.state.cart = App.state.cart.filter((c) => c !== line); renderCart(); }
    });
    $('#lines', view).addEventListener('change', (e) => {
      if (e.target.dataset.act === 'set') setQty(Number(e.target.dataset.id), Number(e.target.value));
    });
    $('#disc', view).addEventListener('input', updateTotals);
    $('#checkout', view).addEventListener('click', checkout);
    $('#clear', view).addEventListener('click', () => { App.state.cart = []; renderCart(); });
    $('#cfab', view).addEventListener('click', openCart);
    $('#cclose', view).addEventListener('click', closeCart);
    $('#cback', view).addEventListener('click', closeCart);

    renderCats(); renderGrid(); renderCart();
  };

  // ======================================================== የሽያጭ ታሪክ (ባለቤት) / የዛሬ ሽያጭ (ሻጭ)
  async function salesPage(view, owner) {
    view.innerHTML = '<div class="loading">በመጫን ላይ…</div>';
    const today = App.todayStr();
    const f = { from: today, to: today, sellerId: '', q: '' };
    const users = owner ? await App.api('GET', '/api/users') : [];
    let data = { sales: [] };

    view.innerHTML = `
      <div class="page-head"><h2>${owner ? 'የሽያጭ ታሪክ' : 'የዛሬ ሽያጬ'}</h2>
<div class="btn-row"><button class="btn primary" id="pdf">${App.icon("file",18)} PDF ሪፖርት</button></div></div>
      ${owner ? `<div class="filters">
        <div><label>ከ</label><input type="date" id="from" value="${f.from}"></div>
        <div><label>እስከ</label><input type="date" id="to" value="${f.to}"></div>
        <div><label>ሻጭ</label><select id="seller"><option value="">ሁሉም</option>${users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></div>
        <div class="grow"><label>ፈልግ</label><input id="sq" type="search" placeholder="ቁጥር፣ እቃ፣ ሻጭ…"></div>
        <div style="flex:0 0 auto"><button class="btn primary" id="go">አሳይ</button></div>
      </div>` : ''}
      <div class="cards" id="sum"></div>
      <div class="card flush"><div class="table-wrap"><table class="stack">
        <thead><tr><th>ደረሰኝ</th><th>ሰዓት</th>${owner ? '<th>ሻጭ</th>' : ''}<th>እቃዎች</th><th>ክፍያ</th><th class="num">ጠቅላላ</th>${owner ? '<th class="num">ትርፍ</th>' : ''}<th></th></tr></thead>
        <tbody id="rows"></tbody></table></div></div>
      <p class="muted" id="note"></p>`;

    function visible() {
      const q = f.q.trim().toLowerCase();
      if (!q) return data.sales;
      return data.sales.filter((s) =>
        (s.receiptNo + ' ' + s.sellerName + ' ' + s.items.map(pname).join(' ')).toLowerCase().includes(q));
    }

    function render() {
      const list = visible();
      const valid = list.filter((s) => !s.voided);
      const rev = valid.reduce((a, s) => a + s.total, 0);
      const items = valid.reduce((a, s) => a + s.items.reduce((x, i) => x + i.qty, 0), 0);
      const profit = valid.reduce((a, s) => a + (s.profit || 0), 0);
      $('#sum', view).innerHTML =
        `<div class="stat"><div class="label">የሽያጭ ብዛት</div><div class="value">${valid.length}</div></div>
         <div class="stat accent"><div class="label">ጠቅላላ ገቢ</div><div class="value">${birr(rev)}</div></div>
         <div class="stat"><div class="label">የተሸጡ እቃዎች</div><div class="value">${items}</div></div>` +
        (owner ? `<div class="stat good"><div class="label">ትርፍ</div><div class="value">${birr(profit)}</div></div>` : '');
      $('#rows', view).innerHTML = list.length
        ? list.map((s) => `<tr class="clickable ${s.voided ? 'voided' : ''}" data-id="${s.id}">
            <td class="nowrap title-cell" data-label="ደረሰኝ">${esc(s.receiptNo)}</td>
            <td class="nowrap" data-label="ሰዓት">${esc(owner ? App.fmtDT(s.date) : App.fmtTime(s.date))}</td>
            ${owner ? `<td data-label="ሻጭ">${esc(s.sellerName)}</td>` : ''}
            <td class="items-cell" data-label="እቃዎች">${s.items.map((i) => `${esc(pname(i))} ×${i.qty}`).join('፣ ')}</td>
            <td data-label="ክፍያ">${esc(App.PAY[s.paymentMethod] || '')}</td>
            <td class="num" data-label="ጠቅላላ">${num(s.total)}</td>
            ${owner ? `<td class="num" data-label="ትርፍ">${num(s.profit)}</td>` : ''}
            <td>${s.voided ? '<span class="badge void">ተሰርዟል</span>' : ''}</td></tr>`).join('')
        : `<tr><td colspan="${owner ? 8 : 6}" class="empty">ምንም ሽያጭ የለም</td></tr>`;
      $('#note', view).textContent = data.truncated ? `⚠ ${data.count} ሽያጭ ተገኝቷል፤ የመጀመሪያዎቹ ብቻ ታይተዋል። የቀን ክልሉን ያጥቡ።` : '';
    }

    async function load() {
      try {
        const qs = owner ? `?from=${f.from}&to=${f.to}&sellerId=${f.sellerId}` : '';
        data = await App.api('GET', '/api/sales' + qs);
        render();
      } catch (e) { App.toast(e.message, 'err'); }
    }

    $('#rows', view).addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (!tr) return;
      const s = data.sales.find((x) => x.id === Number(tr.dataset.id));
      if (s) App.showSale(s, owner, load);
    });
    if (owner) {
      $('#go', view).addEventListener('click', () => {
        f.from = $('#from', view).value || today;
        f.to = $('#to', view).value || f.from;
        f.sellerId = $('#seller', view).value;
        load();
      });
      $('#sq', view).addEventListener('input', (e) => { f.q = e.target.value; render(); });
    }
    $('#pdf', view).addEventListener('click', () => {
      const list = visible();
      if (!list.length) return App.toast('ሽያጭ የለም', 'err');
      App.pdfSales(list, { owner, from: data.from, to: data.to });
    });
    load();
  }

  App.pages.sales = (view) => salesPage(view, true);
  App.pages.mysales = (view) => salesPage(view, false);
})();
