// تبويبات صفحة البطولة: المباريات / جدول. بدون JS يظهر قسم المباريات فقط.
(() => {
  document.querySelectorAll('.tabs').forEach((bar) => {
    const buttons = Array.from(bar.querySelectorAll('[data-tab]'));
    if (buttons.length < 2) return;
    const panels = buttons
      .map((b) => document.getElementById('p-' + b.getAttribute('data-tab')))
      .filter(Boolean);
    if (panels.length < 2) return;

    const show = (name) => {
      for (const b of buttons) {
        const on = b.getAttribute('data-tab') === name;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      }
      for (const p of panels) p.hidden = p.getAttribute('data-panel') !== name;
    };

    // رابط مباشر للجدول: competition/x.html#table
    if (location.hash === '#table' || location.hash === '#جدول') show('table');

    bar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]');
      if (!btn || !bar.contains(btn)) return;
      show(btn.getAttribute('data-tab'));
    });

    bar.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const i = buttons.findIndex((b) => b.classList.contains('is-on'));
      const next = buttons[(i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
      if (next) {
        show(next.getAttribute('data-tab'));
        next.focus();
      }
    });
  });
})();
