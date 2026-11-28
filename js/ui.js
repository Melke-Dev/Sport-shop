/* የዲዛይን መሳሪያዎች: አዶዎች (SVG)፣ አርማ፣ የቁጥር ቆጠራ እንቅስቃሴ */
(function () {
  'use strict';

  const P = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.6"/><rect x="14" y="3" width="7" height="5" rx="1.6"/><rect x="14" y="12" width="7" height="9" rx="1.6"/><rect x="3" y="16" width="7" height="5" rx="1.6"/>',
    pos: '<path d="M6 7.5h12l1.1 12.5H4.9L6 7.5z"/><path d="M9 9V6.8a3 3 0 0 1 6 0V9"/>',
    cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M3 4h3l2.6 11h10.1l2-8H7.2"/>',
    products: '<path d="M8 3 3 6.6l2.4 3.6L8 8.8V21h8V8.8l2.6 1.4L21 6.6 16 3c-.5 2-2.1 3-4 3S8.5 5 8 3z"/>',
    sales: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6"/>',
    reports: '<path d="M4 4v16h16"/><rect x="7.5" y="11" width="3" height="6" rx=".6"/><rect x="12.5" y="7" width="3" height="10" rx=".6"/><rect x="17.5" y="13" width="2.5" height="4" rx=".6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.7a3.4 3.4 0 0 1 0 6.6M18.2 14.2c2.1.7 3.3 2.6 3.3 5.3"/>',
    account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
    more: '<circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none"/>',
    logout: '<path d="M9 4H5v16h4"/><path d="m16 8 4 4-4 4M20 12H9"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h4M9 13h6M9 17h6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
  };

  App.icon = (name, size = 22) =>
    `<svg class="ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

  // አርማ: ቢጫ ማልያ በአረንጓዴ ክብ ውስጥ
  App.logo = (size = 36) =>
    `<svg class="logo" viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true"><circle cx="20" cy="20" r="20" fill="#17503c"/><path d="M14 9 8.5 12.8l2.6 4 2.9-1.5V31h12V15.3l2.9 1.5 2.6-4L26 9c-.6 2.2-2.4 3.4-6 3.4S14.6 11.2 14 9z" fill="#f6c90e"/></svg>`;

  App.initial = (name) => (String(name || '').trim().charAt(0) || '?').toUpperCase();

  // አንድ ጊዜ ብቻ የሚሄድ እንቅስቃሴ: ቁጥሩ ከ0 ወደ ትክክለኛው እሴት ይቆጠራል (አኒሜሽን ለማይፈልጉ ይቀራል)
  App.countUp = (el, to, ms = 800) => {
    if (!el || !(to > 0)) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = App.num(k === 1 ? to : Math.round(to * eased));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
})();
