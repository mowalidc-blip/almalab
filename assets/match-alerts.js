/* ============================================================================
   تنبيهات المباراة: زر جنب المباراة يفتح لوحة فيها مفتاحين — أهداف الماتش
   والنتيجة النهائية. المصدر واحد: لو الزائر مسجّل دخول بنقرا ونكتب من /prefs
   (عشان التنبيه يفضل معاه على أي جهاز)، ولو مش مسجّل بنستخدم /match-sub و
   /match-subscribe بالمفتاح بتاع المتصفح ده.
   اللوحة بتظهر بس للمباريات القادمة أو الشغالة؛ المنتهية بترجع match_over.
   ========================================================================== */
(function () {
  'use strict';

  var ORIGIN = location.origin;
  var SESSION_KEY = 'alm-session';

  var host = document.querySelector('[data-match][data-state]');
  if (!host) return;
  var matchId = host.getAttribute('data-match');
  var state = host.getAttribute('data-state');
  if (!matchId || state === 'finished') return;

  var css =
    '.ma-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line,#e3e3e3);' +
    'background:var(--card,#fff);color:inherit;border-radius:999px;padding:7px 14px;font:inherit;' +
    'font-size:13px;cursor:pointer}' +
    '.ma-btn svg{width:15px;height:15px}' +
    '.ma-ov{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:60;display:flex;' +
    'align-items:flex-end;justify-content:center;padding:0}' +
    '.ma-pn{background:var(--card,#fff);color:inherit;width:100%;max-width:460px;border-radius:16px 16px 0 0;' +
    'padding:18px 18px calc(18px + env(safe-area-inset-bottom,0px));box-shadow:0 -8px 30px rgba(0,0,0,.18)}' +
    '@media(min-width:560px){.ma-ov{align-items:center;padding:16px}' +
    '.ma-pn{border-radius:16px}}' +
    '.ma-h{margin:0 0 4px;font-size:16px;font-weight:700}' +
    '.ma-sub{margin:0 0 14px;font-size:12.5px;opacity:.75;line-height:1.6}' +
    '.ma-r{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 0;' +
    'border-top:1px solid var(--line,#eee)}' +
    '.ma-r span{font-size:14px}' +
    '.ma-sw{position:relative;width:44px;height:26px;flex:0 0 auto}' +
    '.ma-sw input{position:absolute;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}' +
    '.ma-sw i{display:block;width:44px;height:26px;border-radius:999px;background:#cfcfcf;transition:background .15s}' +
    '.ma-sw i:after{content:"";display:block;width:20px;height:20px;border-radius:50%;background:#fff;' +
    'margin:3px;transition:transform .15s}' +
    '.ma-sw input:checked + i{background:var(--accent,#0b6b45)}' +
    '.ma-sw input:checked + i:after{transform:translateX(18px)}' +
    '.ma-sw input:disabled + i{opacity:.5}' +
    '.ma-note{margin:14px 0 0;font-size:12px;opacity:.7}' +
    '.ma-x{margin-top:12px;width:100%;min-height:44px;border-radius:12px;border:1px solid var(--line,#ddd);' +
    'background:transparent;color:inherit;font:inherit;font-size:14px;cursor:pointer}' +
    '.ma-err{margin:10px 0 0;font-size:12.5px;color:#a12b2b}';

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ma-btn';
  btn.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/>' +
    '<path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg><span>تنبيهات</span>';

  var anchor = document.querySelector('a[aria-label*="مشاركة"], a[href*="wa.me"]');
  if (anchor && anchor.parentNode) anchor.parentNode.appendChild(btn);
  else host.parentNode.insertBefore(btn, host.nextSibling);

  function getEndpoint() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.ready
      .then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) { return sub ? sub.endpoint : null; })
      .catch(function () { return null; });
  }

  function session() {
    try { return localStorage.getItem(SESSION_KEY) || null; } catch (e) { return null; }
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    var s = session();
    if (s && opts.auth !== false) headers.Authorization = 'Bearer ' + s;
    return fetch(ORIGIN + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        return { ok: r.ok, status: r.status, body: j };
      });
    });
  }

  function readState() {
    var s = session();
    if (s) {
      return api('/account/me').then(function (res) {
        if (res.ok && res.body && res.body.prefs) {
          var mt = res.body.prefs.mt || {};
          var e = mt[matchId] || null;
          return { signedIn: true, prefs: res.body.prefs, g: !!(e && e.g), f: !!(e && e.f), until: e ? e.until : null };
        }
        return { signedIn: false };
      });
    }
    return getEndpoint().then(function (ep) {
      if (!ep) return { signedIn: false, noEndpoint: true };
      return api('/match-sub?matchId=' + encodeURIComponent(matchId) +
                 '&endpoint=' + encodeURIComponent(ep)).then(function (res) {
        var t = (res.body && res.body.types) || {};
        return { signedIn: false, endpoint: ep, g: !!t.g, f: !!t.f, until: res.body ? res.body.until : null };
      });
    });
  }

  function write(state, g, f) {
    if (state.signedIn) {
      var prefs = state.prefs || {};
      var mt = JSON.parse(JSON.stringify(prefs.mt || {}));
      if (g || f) mt[matchId] = { g: g, f: f, until: state.until || null };
      else delete mt[matchId];
      var body = { c: prefs.c || [], t: prefs.t || [], mt: mt, pv: prefs.pv };
      return api('/prefs', { method: 'POST', body: body }).then(function (res) {
        if (res.ok && res.body && res.body.prefs) state.prefs = res.body.prefs;
        return res.ok;
      });
    }
    return api('/match-subscribe', {
      method: 'POST',
      body: { endpoint: state.endpoint, matchId: matchId, types: { g: g, f: f } }
    }).then(function (res) { return res.ok; });
  }

  var ov = null;

  function open() {
    if (ov) return;
    ov = document.createElement('div');
    ov.className = 'ma-ov';
    ov.innerHTML =
      '<div class="ma-pn" role="dialog" aria-modal="true" aria-labelledby="ma-h">' +
      '<p class="ma-h" id="ma-h">تنبيهات الماتش</p>' +
      '<p class="ma-sub">اختار اللي تحب نبلّغك بيه في الماتش ده.</p>' +
      '<div class="ma-r"><span>أهداف الماتش</span>' +
      '<label class="ma-sw"><input type="checkbox" data-t="g" aria-label="أهداف الماتش"><i></i></label></div>' +
      '<div class="ma-r"><span>النتيجة النهائية</span>' +
      '<label class="ma-sw"><input type="checkbox" data-t="f" aria-label="النتيجة النهائية"><i></i></label></div>' +
      '<p class="ma-note">التنبيهات دي بتخلص لوحدها بعد الماتش.</p>' +
      '<p class="ma-err" hidden></p>' +
      '<button type="button" class="ma-x">إغلاق</button>' +
      '</div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    ov.querySelector('.ma-x').addEventListener('click', close);

    var gi = ov.querySelector('input[data-t="g"]');
    var fi = ov.querySelector('input[data-t="f"]');
    var err = ov.querySelector('.ma-err');
    gi.disabled = fi.disabled = true;

    readState().then(function (state) {
      if (state.noEndpoint) {
        err.hidden = false;
        err.textContent = 'فعّل إشعارات الموقع الأول من صفحة الإشعارات، وبعدها ارجع هنا.';
        return;
      }
      gi.checked = !!state.g;
      fi.checked = !!state.f;
      gi.disabled = fi.disabled = false;

      function save() {
        var g = gi.checked, f = fi.checked;
        gi.disabled = fi.disabled = true;
        err.hidden = true;
        write(state, g, f).then(function (ok) {
          if (!ok) {
            err.hidden = false;
            err.textContent = 'مقدرناش نحفظ الاختيار. جرّب تاني.';
            gi.checked = !g;
            fi.checked = !f;
          }
          gi.disabled = fi.disabled = false;
        }).catch(function () {
          err.hidden = false;
          err.textContent = 'مشكلة في الاتصال. جرّب تاني.';
          gi.disabled = fi.disabled = false;
        });
      }
      gi.addEventListener('change', save);
      fi.addEventListener('change', save);
    }).catch(function () {
      err.hidden = false;
      err.textContent = 'مقدرناش نقرا حالة التنبيهات.';
    });
  }

  function close() {
    if (!ov) return;
    ov.parentNode.removeChild(ov);
    ov = null;
  }

  btn.addEventListener('click', open);
})();
