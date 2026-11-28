/* መግቢያ, የመጀመሪያ ቅንብር, ዋና ገጽ መዋቅር እና ማዘዋወሪያ */
(function () {
  'use strict';
  const { $, $$, esc } = App;
  const root = document.getElementById('app');

  const NAV = {
    owner: [
      ['dashboard', 'ዳሽቦርድ', 'dashboard'], ['pos', 'ሽያጭ', 'pos'], ['products', 'ምርቶች', 'products'],
      ['sales', 'የሽያጭ ታሪክ', 'sales'], ['reports', 'ሪፖርቶች', 'reports'], ['users', 'ተጠቃሚዎች', 'users'], ['account', 'መለያዬ', 'account'],
    ],
    seller: [['pos', 'ሽያጭ', 'pos'], ['mysales', 'የዛሬ ሽያጬ', 'sales'], ['account', 'መለያዬ', 'account']],
  };
  // ስልክ ታች ሜኑ: በቀጥታ የሚታዩ (ሌሎቹ በ «ተጨማሪ» ውስጥ)
  const BOTTOM = {
    owner: ['dashboard', 'products', 'pos', 'reports'],
    seller: ['mysales', 'pos', 'account'],
  };

  function saveToken(t) {
    App.state.token = t;
    try { localStorage.setItem('token', t); } catch { /* private mode */ }
  }

  App.logout = function (msg) {
    try { localStorage.removeItem('token'); } catch { /* ችላ */ }
    App.state.token = null;
    App.state.user = null;
    App.state.cart = [];
    window.onhashchange = null;
    boot(msg);
  };
  App.onUnauthorized = () => App.logout('የመግቢያ ጊዜዎ አብቅቷል። እባክዎ እንደገና ይግቡ።');

  // ------------------------------------------------------------ መግቢያ / መጀመሪያ ቅንብር
  function showLogin(needsSetup, msg) {
    root.innerHTML = `
      <div class="auth">
        <section class="auth-hero">
          <div class="auth-brand">${App.logo(44)}<span>${esc(App.state.shopName)}</span></div>
          <div>
            <h1 class="auth-title">ማልያ፣ ጫማ፣<br>የስፖርት ትጥቅ።<br>ሽያጭዎ በአንድ ቦታ።</h1>
            <ul class="auth-lines"><li>ከስልክ፣ ከታብሌት ወይም ከኮምፒውተር ይግቡ</li><li>ዳታ በደመና ላይ ስለሚቀመጥ አይጠፋም</li><li>ሪፖርቶችን በ PDF ያውርዱ</li></ul>
          </div>
          <div class="auth-no" aria-hidden="true">10</div>
        </section>
        <section class="auth-panel"><div class="login-card">
        <h1>${needsSetup ? 'የመጀመሪያ ቅንብር' : 'እንኳን ደህና መጡ'}</h1>
        <div class="sub">${needsSetup ? 'የባለቤት መለያ ይፍጠሩ' : 'ለመቀጠል ይግቡ'}</div>
        ${msg ? `<div class="login-msg">${esc(msg)}</div>` : ''}
        <form id="lf">
          ${needsSetup ? `
            <div class="field"><label>የሱቅ ስም</label><input name="shopName" maxlength="60" required value="${esc(App.state.shopName)}"></div>
            <div class="field"><label>ሙሉ ስምዎ</label><input name="name" maxlength="60" required autocomplete="name"></div>
            ${App.state.setupCodeRequired ? '<div class="field"><label>የማዋቀሪያ ኮድ</label><input name="setupCode" type="password" required autocomplete="off"><div class="hint">በ Vercel ውስጥ ያስቀመጡት SETUP_CODE።</div></div>' : ''}` : ''}
          <div class="field"><label>የተጠቃሚ ስም</label><input name="username" maxlength="30" required autocomplete="username" autocapitalize="none" autocorrect="off"></div>
          <div class="field"><label>የይለፍ ቃል</label><input name="password" type="password" required minlength="${needsSetup ? 6 : 1}" autocomplete="${needsSetup ? 'new-password' : 'current-password'}"></div>
          ${needsSetup ? `<div class="field"><label>የይለፍ ቃል ድገም</label><input name="again" type="password" required minlength="6" autocomplete="new-password"><div class="hint">ቢያንስ 6 ፊደል/ቁጥር። ይህን መለያ እርስዎ ብቻ ያስቀምጡ።</div></div>` : ''}
          <button class="btn primary big">${needsSetup ? 'መለያ ፍጠር' : 'ግባ'}</button>
        </form>
        </div></section>
      </div>`;
    const form = $('#lf');
    form.elements.username.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(form));
      if (needsSetup && fd.password !== fd.again) return App.toast('የይለፍ ቃሎቹ አይመሳሰሉም', 'err');
      const btn = $('button', form);
      btn.disabled = true;
      try {
        const r = await App.api('POST', needsSetup ? '/api/setup' : '/api/login', fd);
        if (r.shopName) App.state.shopName = r.shopName;
        saveToken(r.token);
        App.state.user = r.user;
        document.title = App.state.shopName;
        showApp();
      } catch (err) {
        App.toast(err.message, 'err');
        btn.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------ ዋና ገጽ
  function showApp() {
    const u = App.state.user;
    const nav = NAV[u.role];
    const roleTxt = u.role === 'owner' ? 'ባለቤት' : 'ሻጭ';
    const by = Object.fromEntries(nav.map((x) => [x[0], x]));
    const bItem = (k) => {
      const [, l, ic] = by[k];
      return `<a class="bn-item${k === 'pos' ? ' bn-main' : ''}" href="#/${k}" data-b="${k}">${App.icon(ic, 24)}<span>${l}</span></a>`;
    };
    const rest = nav.filter((x) => !BOTTOM[u.role].includes(x[0]));
    root.innerHTML = `
      <div class="shell">
        <aside class="side">
          <div class="side-brand">${App.logo(42)}<div class="side-name brand">${esc(App.state.shopName)}</div></div>
          <nav class="nav tabs" id="nav">${nav.map(([k, l, ic]) => `<a href="#/${k}" data-k="${k}" title="${l}">${App.icon(ic)}<span>${l}</span></a>`).join('')}</nav>
          <div class="side-user"><div class="avatar">${esc(App.initial(u.name))}</div>
            <div class="who"><b>${esc(u.name)}</b><span class="badge ${u.role}">${roleTxt}</span></div>
            <button class="icon-btn" id="logout" title="ውጣ" aria-label="ውጣ">${App.icon('logout', 20)}</button></div>
        </aside>
        <div class="main">
          <header class="top"><div class="top-brand">${App.logo(32)}<span>${esc(App.state.shopName)}</span></div>
            <button class="icon-btn" id="logout2" title="ውጣ" aria-label="ውጣ">${App.icon('logout', 22)}</button></header>
          <main id="view" class="view"></main>
        </div>
        <nav class="bnav" id="bnav">${BOTTOM[u.role].map(bItem).join('')}${rest.length ? `<button class="bn-item" id="more" type="button">${App.icon('more', 24)}<span>ተጨማሪ</span></button>` : ''}</nav>
      </div>`;
    $('#logout').addEventListener('click', () => App.logout());
    $('#logout2').addEventListener('click', () => App.logout());
    const more = $('#more');
    if (more) more.addEventListener('click', () => {
      const cur = location.hash.replace(/^#\//, '');
      const ov = document.createElement('div');
      ov.className = 'sheet-overlay';
      ov.innerHTML = `<div class="sheet">${rest.map(([k, l, ic]) => `<a href="#/${k}" class="${k === cur ? 'active' : ''}">${App.icon(ic)}<span>${l}</span>${App.icon('chevron', 18).replace('class="ico"', 'class="ico chev"')}</a>`).join('')}</div>`;
      ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('a')) ov.remove(); });
      document.body.appendChild(ov);
    });
    window.onhashchange = navigate;
    navigate();
  }

  function navigate() {
    const u = App.state.user;
    if (!u) return;
    const allowed = NAV[u.role].map((x) => x[0]);
    let key = location.hash.replace(/^#\//, '');
    if (!allowed.includes(key)) {
      key = allowed[0];
      if (location.hash !== '#/' + key) { location.hash = '#/' + key; return; }
    }
    $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.k === key));
    $$('#bnav .bn-item[data-b]').forEach((a) => a.classList.toggle('active', a.dataset.b === key));
    const mb = $('#more');
    if (mb) mb.classList.toggle('active', !BOTTOM[u.role].includes(key));
    window.scrollTo(0, 0);
    const view = $('#view');
    view.innerHTML = '<div class="loading">በመጫን ላይ…</div>';
    Promise.resolve()
      .then(() => App.pages[key](view))
      .catch((e) => { view.innerHTML = `<div class="card error-box">${esc(e.message)}</div>`; });
  }

  // ------------------------------------------------------------ መነሻ
  async function boot(msg) {
    let status;
    try {
      status = await App.api('GET', '/api/setup-status');
    } catch (e) {
      root.innerHTML = `<div class="center-msg">${esc(e.message)}</div>`;
      return;
    }
    App.state.shopName = status.shopName;
    App.state.setupCodeRequired = !!status.setupCodeRequired;
    App.state.tz = status.tzOffsetMin;
    document.title = status.shopName;

    let token = null;
    try { token = localStorage.getItem('token'); } catch { /* ችላ */ }
    if (token && !status.needsSetup) {
      App.state.token = token;
      try {
        App.state.user = await App.api('GET', '/api/me');
        App.state.shopName = App.state.user.shopName || App.state.shopName;
        return showApp();
      } catch {
        App.state.token = null;
        App.state.user = null;
        try { localStorage.removeItem('token'); } catch { /* ችላ */ }
      }
    }
    showLogin(status.needsSetup, msg);
  }

  boot();
})();
