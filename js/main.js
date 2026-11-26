/* መግቢያ, የመጀመሪያ ቅንብር, ዋና ገጽ መዋቅር እና ማዘዋወሪያ */
(function () {
  'use strict';
  const { $, $$, esc } = App;
  const root = document.getElementById('app');

  const NAV = {
    owner: [
      ['dashboard', 'ዳሽቦርድ'], ['pos', 'ሽያጭ'], ['products', 'ምርቶች'], ['sales', 'የሽያጭ ታሪክ'],
      ['reports', 'ሪፖርቶች'], ['users', 'ተጠቃሚዎች'], ['data', 'ዳታ'], ['account', 'መለያዬ'],
    ],
    seller: [['pos', 'ሽያጭ'], ['mysales', 'የዛሬ ሽያጬ'], ['data', 'ዳታ'], ['account', 'መለያዬ']],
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
  App.onUnauthorized = () => App.logout('የመግቢያ ጊዜዎ አብቅቷል ወይም መለያዎ ተቀይሯል። እባክዎ እንደገና ይግቡ።');

  // ------------------------------------------------------------ መግቢያ / መጀመሪያ ቅንብር
  function showLogin(status, msg) {
    const needsSetup = status.needsSetup;
    const sellerDevice = !needsSetup && status.mode === 'seller';
    root.innerHTML = `
      <div class="login-wrap"><div class="login-card">
        <h1>🏅 ${esc(App.state.shopName)}</h1>
        <div class="sub">${needsSetup ? 'የመጀመሪያ ቅንብር — የባለቤት መለያ ይፍጠሩ' : 'የሽያጭ መመዝገቢያ ሲስተም'}</div>
        ${msg ? `<div class="login-msg">${esc(msg)}</div>` : ''}
        <form id="lf">
          ${needsSetup ? `
            <div class="field"><label>የሱቅ ስም</label><input name="shopName" maxlength="60" required value="${esc(App.state.shopName)}"></div>
            <div class="field"><label>ሙሉ ስምዎ</label><input name="name" maxlength="60" required autocomplete="name"></div>` : ''}
          <div class="field"><label>የተጠቃሚ ስም</label><input name="username" maxlength="30" required autocomplete="username" autocapitalize="none" autocorrect="off"></div>
          <div class="field"><label>የይለፍ ቃል</label><input name="password" type="password" required minlength="${needsSetup ? 6 : 1}" autocomplete="${needsSetup ? 'new-password' : 'current-password'}"></div>
          ${needsSetup ? `<div class="field"><label>የይለፍ ቃል ድገም</label><input name="again" type="password" required minlength="6" autocomplete="new-password"><div class="hint">ቢያንስ 6 ፊደል/ቁጥር።</div></div>` : ''}
          <button class="btn primary big">${needsSetup ? 'መለያ ፍጠር' : 'ግባ'}</button>
        </form>
        ${needsSetup || sellerDevice ? `<hr style="border:0;border-top:1px solid var(--line);margin:18px 0 12px">
          ${needsSetup ? '<p class="muted" style="margin:0 0 8px">ሌላ መሳሪያ ላይ ነው የሚጠቀሙት?</p>' : ''}
          <div class="btn-row">
            <button type="button" class="btn small" id="impPkg">📦 የባለቤት ፓኬጅ አስገባ${sellerDevice ? ' / አዘምን' : ' (ሻጭ ነኝ)'}</button>
            ${needsSetup ? '<button type="button" class="btn small" id="impBk">↺ ከ backup ፋይል መልስ</button>' : ''}
          </div>` : ''}
      </div></div>`;
    const form = $('#lf');
    form.elements.username.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(form));
      if (needsSetup && fd.password !== fd.again) return App.toast('የይለፍ ቃሎቹ አይመሳሰሉም', 'err');
      const btn = $('button.primary', form);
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
    const pk = $('#impPkg');
    if (pk) pk.addEventListener('click', () => App.pickFile(async ([f]) => {
      try {
        const r = await App.api('POST', '/api/import/package', await App.readJsonFile(f));
        boot(`ፓኬጁ ገብቷል (${r.products} ምርት፣ ${r.users} ሻጭ)። አሁን በሻጭ መለያዎ ይግቡ።`);
      } catch (err) { App.toast(err.message, 'err'); }
    }));
    const bk = $('#impBk');
    if (bk) bk.addEventListener('click', () => App.pickFile(async ([f]) => {
      try {
        const r = await App.api('POST', '/api/import/backup', await App.readJsonFile(f));
        boot(`ዳታው ተመልሷል (${r.products} ምርት፣ ${r.sales} ሽያጭ)። አሁን ይግቡ።`);
      } catch (err) { App.toast(err.message, 'err'); }
    }));
  }

  // ------------------------------------------------------------ ዋና ገጽ
  function showApp() {
    const u = App.state.user;
    root.innerHTML = `
      <header class="topbar">
        <div class="brand">🏅 <span>${esc(App.state.shopName)}</span></div>
        <div class="who"><span class="badge ${u.role}">${u.role === 'owner' ? 'ባለቤት' : 'ሻጭ'}</span><span>${esc(u.name)}</span>
          <button class="btn small" id="logout">ውጣ</button></div>
      </header>
      <nav class="tabs" id="nav">${NAV[u.role].map(([k, l]) => `<a href="#/${k}" data-k="${k}">${l}</a>`).join('')}</nav>
      <main id="view" class="view"></main>`;
    $('#logout').addEventListener('click', () => App.logout());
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
      await App.local.ready;
      status = await App.api('GET', '/api/setup-status');
    } catch {
      root.innerHTML = '<div class="center-msg">ዳታ ማከማቻው አልተከፈተም። Private/Incognito መስኮት ወይም የ browser ማከማቻ እገዳ ሊሆን ይችላል። በተለመደው መስኮት ይክፈቱ።</div>';
      return;
    }
    App.state.shopName = status.shopName;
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
    showLogin(status, msg);
  }

  boot();
})();
