/* PDF ሪፖርቶች — የ browser ማተሚያ መስኮትን ተጠቅሞ «Save as PDF» (አማርኛ ፊደል በትክክል ይታያል) */
(function () {
  'use strict';
  const { esc, num, birr, pname } = App;

  const PERIODS = { daily: 'ዕለታዊ', weekly: 'ሳምንታዊ', monthly: 'ወርሃዊ', yearly: 'አመታዊ' };

  function periodLabel(period, r) {
    const [y, m] = r.from.split('-').map(Number);
    if (period === 'daily') return `${r.from} (${App.weekday(r.from)})`;
    if (period === 'weekly') return `${r.from} — ${r.to}`;
    if (period === 'monthly') return `${App.MONTHS[m - 1]} ${y}`;
    return String(y);
  }
  function rowLabel(period, label) {
    if (period === 'daily') return label;
    if (period === 'weekly') return `${App.weekday(label)} ${label}`;
    if (period === 'yearly') return App.MONTHS[Number(label) - 1];
    return `ቀን ${label}`;
  }
  const COL = { daily: 'ሰዓት', weekly: 'ቀን', monthly: 'ቀን', yearly: 'ወር' };

  function head(title, sub) {
    return `<div class="pdf-head"><div><div class="pdf-shop">${esc(App.state.shopName)}</div><h1>${esc(title)}</h1><div class="pdf-sub">${esc(sub)}</div></div>
      <div class="pdf-meta">የተዘጋጀው: ${esc(App.fmtDT(new Date().toISOString()))}<br>በ: ${esc(App.state.user.name)}</div></div>`;
  }
  const kv = (items) => `<div class="pdf-kv">${items.map(([l, v]) => `<div><span>${esc(l)}</span><b>${esc(String(v))}</b></div>`).join('')}</div>`;
  function table(heads, rows, totalRow) {
    if (!rows.length) return '<p class="pdf-empty">ዳታ የለም</p>';
    const th = heads.map((h, i) => `<th class="${i === 0 ? '' : 'num'}">${esc(h)}</th>`).join('');
    const tr = (cells, cls = '') => `<tr class="${cls}">${cells.map((c, i) => `<td class="${i === 0 ? '' : 'num'}">${c}</td>`).join('')}</tr>`;
    return `<table><thead><tr>${th}</tr></thead><tbody>${rows.map((r) => tr(r)).join('')}${totalRow ? tr(totalRow, 'total') : ''}</tbody></table>`;
  }

  // ---------------------------------------------------------- ሪፖርት (ባለቤት)
  App.reportHTML = function (period, rep) {
    const s = rep.summary;
    const lab = periodLabel(period, rep);
    const active = rep.series.filter((i) => i.count > 0);
    const body = `
      ${head(`${PERIODS[period]} የሽያጭ ሪፖርት`, lab)}
      ${kv([['ጠቅላላ ገቢ', birr(s.revenue)], ['ትርፍ', birr(s.profit)], ['የሽያጭ ብዛት', s.count], ['የተሸጡ እቃዎች', s.itemsSold],
        ['አማካይ ሽያጭ', birr(s.avgSale)], ['የተሰጠ ቅናሽ', birr(s.discount)], ['የተሰረዙ ደረሰኞች', s.voidedCount + (s.voidedCount ? ` (${birr(s.voidedAmount)})` : '')]])}
      <h3>ሽያጭ በ${COL[period]}</h3>
      ${table([COL[period], 'የሽያጭ ብዛት', 'ገቢ (ብር)', 'ትርፍ (ብር)'],
        active.map((i) => [esc(rowLabel(period, i.label)), i.count, num(i.revenue), num(i.profit)]),
        ['ድምር', s.count, num(s.revenue), num(s.profit)])}
      <h3>የተሸጡ ምርቶች</h3>
      ${table(['ምርት', 'ብዛት', 'ገቢ (ብር)', 'ትርፍ (ብር)'], rep.topProducts.slice(0, 25).map((p) => [esc(pname(p)), p.qty, num(p.revenue), num(p.profit)]))}
      <h3>በምድብ</h3>
      ${table(['ምድብ', 'ብዛት', 'ገቢ (ብር)', 'ትርፍ (ብር)'], rep.byCategory.map((c) => [esc(c.category), c.qty, num(c.revenue), num(c.profit)]))}
      <h3>በሻጭ</h3>
      ${table(['ሻጭ', 'የሽያጭ ብዛት', 'ገቢ (ብር)'], rep.bySeller.map((x) => [esc(x.name), x.count, num(x.revenue)]))}
      <h3>በክፍያ ዘዴ</h3>
      ${table(['ዘዴ', 'የሽያጭ ብዛት', 'ገቢ (ብር)'], rep.byPayment.map((x) => [esc(App.PAY[x.method] || x.method), x.count, num(x.revenue)]))}`;
    return { html: body, name: `${PERIODS[period]}-ሪፖርት-${rep.from}` };
  };

  // ---------------------------------------------------------- የሽያጭ ዝርዝር (ባለቤት: ሁሉም፤ ሻጭ: የራሱ)
  App.salesHTML = function (sales, { owner, from, to }) {
    const valid = sales.filter((s) => !s.voided);
    const rev = valid.reduce((a, s) => a + s.total, 0);
    const items = valid.reduce((a, s) => a + s.items.reduce((x, i) => x + i.qty, 0), 0);
    const profit = valid.reduce((a, s) => a + (s.profit || 0), 0);
    const range = from === to ? from : `${from} — ${to}`;
    const pay = {};
    for (const s of valid) { pay[s.paymentMethod] = pay[s.paymentMethod] || { c: 0, t: 0 }; pay[s.paymentMethod].c++; pay[s.paymentMethod].t += s.total; }
    const rows = [...sales].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).map((s) => {
      const cells = [
        esc(s.receiptNo + (s.voided ? ' (ተሰርዟል)' : '')),
        esc(owner ? App.fmtDT(s.date) : App.fmtTime(s.date)),
        ...(owner ? [esc(s.sellerName)] : []),
        s.items.map((i) => `${esc(pname(i))} ×${i.qty}`).join('، '),
        esc(App.PAY[s.paymentMethod] || ''),
        num(s.total),
        ...(owner ? [num(s.profit)] : []),
      ];
      return { cells, voided: s.voided };
    });
    const heads = ['ቁጥር', owner ? 'ቀን/ሰዓት' : 'ሰዓት', ...(owner ? ['ሻጭ'] : []), 'እቃዎች', 'ክፍያ', 'ጠቅላላ (ብር)', ...(owner ? ['ትርፍ (ብር)'] : [])];
    const th = heads.map((h) => `<th>${esc(h)}</th>`).join('');
    const numIdx = new Set([heads.indexOf('ጠቅላላ (ብር)'), heads.indexOf('ትርፍ (ብር)')]);
    const tr = (cells, cls) => `<tr class="${cls}">${cells.map((c, i) => `<td class="${numIdx.has(i) ? 'num' : ''}">${c}</td>`).join('')}</tr>`;
    const totalCells = heads.map((h, i) => (i === 0 ? 'ድምር' : h === 'ጠቅላላ (ብር)' ? num(rev) : h === 'ትርፍ (ብር)' ? num(profit) : ''));
    const title = owner ? 'የሽያጭ ዝርዝር ሪፖርት' : `የሽያጭ ሪፖርት — ${App.state.user.name}`;
    const html = `
      ${head(title, range)}
      ${kv([['የሽያጭ ብዛት', valid.length], ['ጠቅላላ ገቢ', birr(rev)], ['የተሸጡ እቃዎች', items], ...(owner ? [['ትርፍ', birr(profit)]] : [])])}
      <h3>በክፍያ ዘዴ</h3>
      ${table(['ዘዴ', 'የሽያጭ ብዛት', 'ገቢ (ብር)'], Object.entries(pay).map(([m, v]) => [esc(App.PAY[m] || m), v.c, num(v.t)]))}
      <h3>የሽያጮች ዝርዝር</h3>
      ${rows.length ? `<table><thead><tr>${th}</tr></thead><tbody>${rows.map((r) => tr(r.cells, r.voided ? 'void' : '')).join('')}${tr(totalCells, 'total')}</tbody></table>` : '<p class="pdf-empty">ሽያጭ የለም</p>'}`;
    return { html, name: `ሽያጭ-${owner ? 'ዝርዝር' : App.state.user.username}-${from}${from === to ? '' : '_' + to}` };
  };

  // ---------------------------------------------------------- ቅድመ እይታ + «PDF አውርድ»
  App.showPdf = function ({ html, name }) {
    const doc = `<div class="pdf-doc">${html}</div>`;
    App.modal({
      title: 'PDF ሪፖርት',
      wide: true,
      body: `<div class="pdf-hint">«PDF አውርድ» ን ሲጫኑ በሚከፈተው የማተሚያ መስኮት ውስጥ መድረሻ (Destination / Printer) ላይ <b>«Save as PDF»</b> (ወይም «PDF አስቀምጥ») ይምረጡ፤ ከዚያ «Save» ይጫኑ።</div>
        <div class="pdf-preview">${doc}</div>
        <div class="actions"><button type="button" class="btn" data-x>ዝጋ</button><button type="button" class="btn primary" data-go>📄 PDF አውርድ</button></div>`,
      onMount(box, close) {
        App.$('[data-x]', box).addEventListener('click', close);
        App.$('[data-go]', box).addEventListener('click', () => {
          const old = document.title;
          document.title = name; // የ PDF ፋይል ስም ይሆናል
          const restore = () => { document.title = old; window.removeEventListener('afterprint', restore); };
          window.addEventListener('afterprint', restore);
          App.printHTML(doc);
        });
      },
    });
  };

  App.pdfReport = (period, rep) => App.showPdf(App.reportHTML(period, rep));
  App.pdfSales = (sales, opts) => App.showPdf(App.salesHTML(sales, opts));
})();
