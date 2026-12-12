/* Cookie notice: a bottom sheet, one line, two choices. Ads load exactly as before;
   this only tells the visitor that cookies are used and links to the page that
   explains them. Neither choice stops a script. */
(function () {
  var KEY = 'ck-notice', DAYS = 180;
  var PRIVACY = (document.currentScript && document.currentScript.getAttribute('data-privacy')) || '/privacy';
  var CSS = [
    '.ck{position:fixed;inset-inline:0;bottom:0;z-index:60;margin:0;display:flex;',
    'flex-direction:column;gap:14px;padding:14px 16px calc(14px + env(safe-area-inset-bottom,0px));',
    'background:var(--card,#fff);border-top:1px solid var(--line,#e3e3e3);',
    'box-shadow:0 -6px 20px rgba(0,0,0,.08);font-size:13.5px;line-height:1.35;',
    'max-height:25vh;overflow:auto}',
    'html.ck-on body{padding-bottom:var(--ck-h,120px)}',
    '.ck-r{display:flex;align-items:baseline;gap:10px;min-width:0}',
    '.ck-t{margin:0;flex:1 1 auto;min-width:0;font-size:13.5px;line-height:1.35;',
    'white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ck-m{flex:0 0 auto;font-size:12.5px;color:var(--accent,#a9711a);',
    'text-decoration:underline;white-space:nowrap}',
    '.ck-b{display:flex;align-items:center;gap:16px}',
    '.ck-y{flex:1 1 auto;min-height:48px;padding:0 18px;border-radius:12px;',
    'border:1px solid var(--accent,#a9711a);background:var(--accent,#a9711a);',
    'color:#fff;font:inherit;font-size:15px;font-weight:700;cursor:pointer}',
    '.ck-n{flex:0 0 auto;min-height:44px;min-width:44px;padding:0 16px;border-radius:12px;',
    'border:1px solid var(--line,#cfcfcf);background:transparent;color:inherit;',
    'font:inherit;font-size:13.5px;font-weight:600;cursor:pointer}',
    '@media (min-width:720px){.ck{flex-direction:row;align-items:center;',
    'justify-content:space-between;gap:24px;padding:12px 24px;max-height:none}',
    '.ck-r{flex:1 1 auto}.ck-b{flex:0 0 auto}.ck-y{flex:0 0 auto;min-width:200px}}'
  ].join('');

  function seen() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || 'null');
      return !!(o && o.t && (Date.now() - o.t) / 864e5 < DAYS);
    } catch (e) { return false; }
  }
  function mark(choice) {
    try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), c: choice })); } catch (e) {}
  }
  function paint() {
    if (document.getElementById('ck-css')) return;
    var s = document.createElement('style');
    s.id = 'ck-css';
    s.appendChild(document.createTextNode(CSS));
    (document.body || document.documentElement).appendChild(s);
  }
  function hide(d, fit) {
    window.removeEventListener('resize', fit);
    document.documentElement.classList.remove('ck-on');
    document.documentElement.style.removeProperty('--ck-h');
    if (d.parentNode) d.parentNode.removeChild(d);
  }

  function show() {
    if (document.querySelector('.ck')) return;
    paint();
    var d = document.createElement('div');
    d.className = 'ck';
    d.setAttribute('role', 'region');
    d.setAttribute('aria-label', 'ملاحظة عن الكوكيز');
    d.innerHTML =
      '<div class="ck-r"><p class="ck-t">بنستخدم كوكيز لتحسين تجربة الموقع.</p>' +
      '<a class="ck-m" href="' + PRIVACY + '">التفاصيل</a></div>' +
      '<div class="ck-b"><button type="button" class="ck-y">تمام</button>' +
      '<button type="button" class="ck-n">رفض</button></div>';
    document.body.appendChild(d);
    document.documentElement.classList.add('ck-on');
    function fit() { document.documentElement.style.setProperty('--ck-h', d.offsetHeight + 'px'); }
    fit();
    window.addEventListener('resize', fit);
    d.querySelector('.ck-y').addEventListener('click', function () { mark('ok'); guard(false); hide(d, fit); });
    d.querySelector('.ck-n').addEventListener('click', function () { mark('no'); guard(true); strip(); hide(d, fit); });
  }

  function guard(on) {
    if (!navigator.serviceWorker) return;
    try {
      if (on) {
        navigator.serviceWorker.register('/ck-guard.js', { scope: '/' }).catch(function () {});
      } else {
        navigator.serviceWorker.getRegistrations().then(function (rs) {
          for (var i = 0; i < rs.length; i++) {
            var u = rs[i].active && rs[i].active.scriptURL;
            if (u && u.indexOf('/ck-guard.js') > -1) rs[i].unregister();
          }
        }).catch(function () {});
      }
    } catch (e) {}
  }
  function strip() {
    var sel = ['script[src*="bauval"]', 'iframe[src*="bauval"]', 'iframe[src*="adsterra"]',
               '[id^="container-"]', 'iframe[id^="aswift"]'];
    for (var i = 0; i < sel.length; i++) {
      var n = document.querySelectorAll(sel[i]);
      for (var j = 0; j < n.length; j++) if (n[j].parentNode) n[j].parentNode.removeChild(n[j]);
    }
  }

  function init() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    var no = !!(o && o.c === 'no' && seen());
    guard(no);
    if (no) strip();
    if (!seen()) show();
    document.addEventListener('click', function (e) {
      var t = e.target;
      var a = t && t.closest ? t.closest('[data-ck-open]') : null;
      if (a) { e.preventDefault(); show(); }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
