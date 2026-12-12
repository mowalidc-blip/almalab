/* ============================================================================
   الملعب — طبقة التطبيق والإشعارات (client)
   ----------------------------------------------------------------------------
   - يسجّل الـ Service Worker (عشان التطبيق يفتح أوفلاين ويستقبل إشعارات).
   - يوري زر "تثبيت" لما المتصفح يسمح بيه، ويخفيه لو التطبيق متثبت أصلاً.
   - يفتح لوحة "إشعارات الأهداف": القارئ يختار فرق/بطولات، وبعدها بس بنطلب
     إذن الإشعارات — طلب الإذن من غير اختيار بيترفض وبيتقفل للأبد.
   - يبعت الاختيار + الاشتراك للـ Worker.
   ========================================================================== */
(function () {
  'use strict';

  var CFG = self.ALMALAB_PWA || {};
  var LS_PREFS = 'almalab.follow.v1';
  var LS_SYNC = 'almalab.follow.sync.v1';
  var LS_SUB = 'almalab.push.on.v1';
  var LS_ENDPOINT = 'almalab.push.endpoint.v1';
  var LS_RETIRE = 'almalab.push.retire.v1';
  var DATA_URL = '/data/pwa/comps.json';

  var state = {
    prefs: { c: [], t: [] },
    data: null,
    loading: false,
    busy: false,
    deferredInstall: null,
    subscribed: false,
    permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  };

  /* ------------------------------------------------------------------ أدوات */

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function make(tag, attrs, kids) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'class') node.className = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : String(v));
      });
    }
    (kids || []).forEach(function (kid) {
      if (kid) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    });
    return node;
  }

  function isIOS() {
    var ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }

  function isStandalone() {
    if (self.navigator.standalone === true) return true;
    return !!(self.matchMedia && self.matchMedia('(display-mode: standalone)').matches);
  }

  function supportsPush() {
    return 'serviceWorker' in navigator && 'PushManager' in self && 'Notification' in self;
  }

  function workerBase() {
    return String(CFG.workerUrl || '').replace(/\/+$/, '');
  }

  function configured() {
    return !!(workerBase() && CFG.vapidPublicKey);
  }

  function b64urlToBytes(value) {
    var pad = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4));
    var raw = atob((value + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  }

  function loadPrefs() {
    try {
      var raw = localStorage.getItem(LS_PREFS);
      if (raw) {
        var parsed = JSON.parse(raw);
        state.prefs = {
          c: Array.isArray(parsed.c) ? parsed.c.slice(0, 40) : [],
          t: Array.isArray(parsed.t) ? parsed.t.slice(0, 60) : []
        };
      }
    } catch (err) {
      state.prefs = { c: [], t: [] };
    }
    try {
      state.subscribed = localStorage.getItem(LS_SUB) === '1';
    } catch (err) { /* storage unavailable */ }
  }

  function savePrefs() {
    try {
      localStorage.setItem(LS_PREFS, JSON.stringify(state.prefs));
      // نسخة للـ Service Worker: لو المتصفح جدّد الاشتراك لوحده يلاقي الاختيار
      idbPut('prefs', state.prefs);
    } catch (err) {
      /* التخزين مقفول: الشغل يكمّل في الذاكرة بس */
    }
  }

  function prefsHash(prefs) {
    var parts = prefs.c.slice().sort().concat(prefs.t.slice().sort());
    return parts.join('|');
  }

  function idbPut(key, value) {
    try {
      var open = indexedDB.open('almalab-pwa', 1);
      open.onupgradeneeded = function () {
        var db = open.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      open.onsuccess = function () {
        var db = open.result;
        if (!db.objectStoreNames.contains('kv')) return;
        db.transaction('kv', 'readwrite').objectStore('kv').put(value, key);
      };
    } catch (err) {
      /* مفيش IndexedDB: مفيش مشكلة */
    }
  }

  function selectedCount() {
    return state.prefs.c.length + state.prefs.t.length;
  }

  function hasTeam(slug, ab) {
    return state.prefs.t.indexOf(slug + ':' + ab) >= 0;
  }

  function toggle(list, value, on) {
    var i = list.indexOf(value);
    if (on && i < 0) list.push(value);
    if (!on && i >= 0) list.splice(i, 1);
  }

  /* تطبيع عربي للبحث — نفس القواعد بالحرف في tools/pwa-build.mjs (normAr).
     أ إ آ ٱ → ا، ى ئ → ي، ؤ → و، ة → ه، وبعدين نشيل التشكيل والتطويل. */
  function normAr(value) {
    return String(value || '')
      .replace(/[\u064B-\u0652\u0670\u0640\u06D6-\u06ED\u200C\u200D]/g, '')
      .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0626/g, '\u064A')
      .replace(/\u0624/g, '\u0648')
      .replace(/\u0629/g, '\u0647')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  // "ال" في أول الكلمة بتتجاهل في الاتجاهين: "الأهلي" = "اهلي"
  function arHit(name, q) {
    if (!q) return true;
    if (name.indexOf(q) >= 0) return true;
    return name.replace(/^ال/, '').indexOf(q.replace(/^ال/, '')) >= 0;
  }

  /* ------------------------------------------------------- تسجيل الـ SW */

  var swReady = null;
  function registerSW() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    if (swReady) return swReady;
    swReady = navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(function (reg) {
        document.documentElement.setAttribute('data-pwa-sw', 'registered');
        return reg;
      })
      .catch(function () {
        document.documentElement.setAttribute('data-pwa-sw', 'failed');
        return null;
      });
    return swReady;
  }

  /* ------------------------------------------------------------ الواجهة */

  var ui = { dialog: null, list: null, count: null, action: null, status: null, installRow: null, search: null };

  function status(text, kind) {
    if (!ui.status) return;
    ui.status.textContent = text || '';
    ui.status.className = 'pwa-status' + (kind ? ' is-' + kind : '');
    ui.status.hidden = !text;
  }

  function buildDialog() {
    if (ui.dialog) return ui.dialog;

    var close = make('button', {
      type: 'button',
      class: 'pwa-x',
      'aria-label': 'إغلاق',
      onclick: function () {
        ui.dialog.close();
      }
    }, ['\u00d7']);

    ui.installRow = make('div', { class: 'pwa-install', hidden: true });
    ui.search = make('input', {
      type: 'search',
      class: 'pwa-search',
      placeholder: 'دوّر على فريق أو بطولة',
      'aria-label': 'بحث في الفرق والبطولات',
      oninput: function () {
        filter(ui.search.value);
      }
    });
    ui.list = make('div', { class: 'pwa-list' });
    ui.count = make('span', { class: 'pwa-count' }, ['لسه مختارتش حاجة']);
    ui.action = make('button', {
      type: 'button',
      class: 'btn pwa-go',
      disabled: true,
      onclick: function () {
        activate();
      }
    }, ['شغّل الإشعارات']);
    ui.status = make('p', { class: 'pwa-status', hidden: true, role: 'status', 'aria-live': 'polite' });

    var body = make('div', { class: 'pwa-body' }, [
      make('p', { class: 'pwa-lead' }, ['اختار فريق أو بطولة، وهنبعتلك إشعار على كل هدف، من غير ما تنزّل أي تطبيق.']),
      ui.installRow,
      ui.search,
      ui.list
    ]);

    var foot = make('div', { class: 'pwa-foot' }, [
      ui.count,
      ui.action
    ]);

    var inner = make('div', { class: 'pwa-dlg-in' }, [
      make('div', { class: 'pwa-dlg-h' }, [make('h2', { id: 'pwa-dlg-t', text: 'إشعارات الأهداف' }), close]),
      body,
      foot,
      ui.status
    ]);

    var dialog = make('dialog', { class: 'pwa-dlg', id: 'pwa-dlg', 'aria-labelledby': 'pwa-dlg-t' }, [inner]);
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) dialog.close();
    });
    document.body.appendChild(dialog);
    ui.dialog = dialog;
    return dialog;
  }

  function renderInstallRow() {
    if (!ui.installRow) return;
    ui.installRow.textContent = '';
    ui.installRow.hidden = true;

    if (isStandalone()) return;

    if (state.deferredInstall) {
      ui.installRow.hidden = false;
      ui.installRow.appendChild(
        make('span', { class: 'pwa-install-t' }, ['ثبّت "الملعب" على شاشتك الرئيسية'])
      );
      ui.installRow.appendChild(
        make('button', {
          type: 'button',
          class: 'btn pwa-install-b',
          onclick: function () {
            install();
          }
        }, ['تثبيت'])
      );
      return;
    }

    if (isIOS()) {
      ui.installRow.hidden = false;
      ui.installRow.appendChild(
        make('span', { class: 'pwa-install-t' }, [
          'على الآيفون: دوس زر المشاركة في سفاري ← "إضافة إلى الشاشة الرئيسية"، وبعدها افتح الموقع من الأيقونة عشان الإشعارات تشتغل.'
        ])
      );
    }
  }

  function filter(query) {
    var q = normAr(query);
    var items = ui.list ? ui.list.querySelectorAll('[data-comp]') : [];
    var order = [];
    Array.prototype.forEach.call(items, function (comp) {
      var cname = comp.getAttribute('data-nname') || normAr(comp.getAttribute('data-name') || '');
      var compHit = arHit(cname, q);
      var teams = comp.querySelectorAll('[data-team]');
      var teamHit = false;
      var matched = [];
      Array.prototype.forEach.call(teams, function (team) {
        var tname = team.getAttribute('data-nname') || normAr(team.getAttribute('data-name') || '');
        var hit = compHit || arHit(tname, q);
        team.hidden = !hit;
        if (hit) {
          matched.push(team);
          if (!compHit) teamHit = true;
        }
      });
      comp.hidden = !(compHit || teamHit);
      if (comp.classList) comp.classList.toggle('is-team-hit', !!teamHit);

      var wrap = comp.querySelector('.pwa-teams');
      var more = comp.querySelector('.pwa-more');
      if (teamHit && wrap) {
        // البحث عن فريق: الفرق تفتح لوحدها، والفريق اللي اتلقى يظهر الأول
        wrap.hidden = false;
        if (more) {
          more.hidden = true;
          more.setAttribute('aria-expanded', 'true');
        }
        for (var i = matched.length - 1; i >= 0; i -= 1) {
          wrap.insertBefore(matched[i], wrap.firstChild);
        }
      } else if (more) {
        more.hidden = false;
      }
      if (!comp.hidden) order.push({ el: comp, team: teamHit ? 1 : 0 });
    });

    // نتايج الفرق الأول، وبعدين البطولات اللي اسمها اتلقى
    order.sort(function (a, b) { return b.team - a.team; });
    order.forEach(function (row) { ui.list.appendChild(row.el); });
  }

  function renderList() {
    if (!ui.list) return;
    ui.list.textContent = '';

    if (state.loading) {
      ui.list.appendChild(make('p', { class: 'pwa-empty', text: 'بيتحمّل…' }));
      return;
    }
    if (!state.data || !state.data.c || !state.data.c.length) {
      ui.list.appendChild(make('p', { class: 'pwa-empty', text: 'مش قادرين نجيب قائمة الفرق دلوقتي. جرّب تاني بعد شوية.' }));
      return;
    }

    state.data.c.forEach(function (comp) {
      var slug = comp.s;
      var compEl = null;
      var compBox = make('input', {
        type: 'checkbox',
        'data-k': 'c:' + slug,
        onchange: function (event) {
          toggle(state.prefs.c, slug, event.target.checked);
          if (event.target.checked) {
            // متابعة البطولة كلها بتلغي اختيار فرقها واحد واحد (مفيش تكرار)
            state.prefs.t = state.prefs.t.filter(function (key) {
              return key.indexOf(slug + ':') !== 0;
            });
            if (compEl) {
              Array.prototype.forEach.call(compEl.querySelectorAll('[data-team] input'), function (input) {
                input.checked = false;
              });
            }
          }
          refreshFoot();
        }
      });
      compBox.checked = state.prefs.c.indexOf(slug) >= 0;

      var teamWrap = make('div', { class: 'pwa-teams', hidden: true });
      (comp.t || []).forEach(function (team) {
        var box = make('input', {
          type: 'checkbox',
          onchange: function (event) {
            toggle(state.prefs.t, slug + ':' + team.a, event.target.checked);
            if (event.target.checked) {
              toggle(state.prefs.c, slug, false);
              compBox.checked = false;
            }
            refreshFoot();
          }
        });
        box.checked = hasTeam(slug, team.a);
        teamWrap.appendChild(
          make('label', { class: 'pwa-chip', 'data-team': '', 'data-name': team.n, 'data-nname': team.nt || normAr(team.n) }, [box, make('span', { text: team.n })])
        );
      });

      var more = make('button', {
        type: 'button',
        class: 'pwa-more',
        'aria-expanded': 'false',
        onclick: function () {
          var open = teamWrap.hidden;
          teamWrap.hidden = !open;
          more.setAttribute('aria-expanded', open ? 'true' : 'false');
          more.textContent = open ? 'إخفاء الفرق' : 'الفرق';
        }
      }, ['الفرق']);

      var row = make('div', { class: 'pwa-comp-h' }, [
        make('label', { class: 'pwa-check' }, [compBox, make('span', { text: comp.n })]),
        more
      ]);

      compEl = make('div', { class: 'pwa-comp', 'data-comp': slug, 'data-name': comp.n, 'data-nname': comp.nc || normAr(comp.n) }, [row, teamWrap]);
      ui.list.appendChild(compEl);
    });
  }

  function renderSummary() {
    var el = document.getElementById('pwa-picked');
    if (!el) return;
    if (!selectedCount()) {
      el.textContent = 'لسه مختارتش حاجة.';
      return;
    }
    loadData().then(function () {
      var names = [];
      if (state.data && state.data.c) {
        state.data.c.forEach(function (comp) {
          if (state.prefs.c.indexOf(comp.s) >= 0) names.push(comp.n);
          (comp.t || []).forEach(function (team) {
            if (hasTeam(comp.s, team.a)) names.push(team.n + ' (' + comp.n + ')');
          });
        });
      }
      el.textContent = names.length ? names.join(' · ') : 'لسه مختارتش حاجة.';
    });
  }

  function refreshFoot() {
    var n = selectedCount();
    renderSummary();
    if (ui.count) {
      ui.count.textContent = n ? 'مختار: ' + n : 'لسه مختارتش حاجة';
    }
    if (ui.action) {
      ui.action.disabled = n === 0 || state.busy;
      ui.action.textContent = state.subscribed ? 'حفظ التغييرات' : 'شغّل الإشعارات';
    }
  }

  function loadData() {
    if (state.data || state.loading) return Promise.resolve();
    state.loading = true;
    renderList();
    return fetch(DATA_URL, { credentials: 'omit' })
      .then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
      })
      .then(function (data) {
        state.data = data;
      })
      .catch(function () {
        state.data = null;
      })
      .then(function () {
        state.loading = false;
        renderList();
        refreshFoot();
        filter(ui.search ? ui.search.value : '');
      });
  }

  function open() {
    buildDialog();
    renderInstallRow();
    refreshFoot();

    if (!supportsPush()) {
      status(isIOS() && !isStandalone()
        ? 'الإشعارات على الآيفون بتشتغل بعد ما تضيف الموقع للشاشة الرئيسية (زر المشاركة ← إضافة إلى الشاشة الرئيسية).'
        : 'المتصفح ده مش بيدعم إشعارات الويب. جرّب كروم على أندرويد أو سفاري على الآيفون بعد إضافة الموقع للشاشة الرئيسية.');
    } else if (state.permission === 'denied') {
      status('الإشعارات مقفولة للموقع ده من إعدادات المتصفح. من الأيقونة اللي جنب العنوان: الإشعارات ← السماح، وبعدها ارجع هنا.');
    } else if (!configured()) {
      status('الإشعارات لسه مش متظبطة على السيرفر. (محتاجة خطوات النشر في RUNBOOK.)');
    } else if (state.subscribed) {
      status('الإشعارات شغالة. أي تعديل في الاختيار بيتحفظ أول ما تدوس حفظ.', 'ok');
    } else {
      status('');
    }

    if (!ui.dialog.open) {
      if (typeof ui.dialog.showModal === 'function') ui.dialog.showModal();
      else ui.dialog.setAttribute('open', '');
    }
    loadData();
    return ui.dialog;
  }

  function install() {
    var prompt = state.deferredInstall;
    if (!prompt) return;
    prompt.prompt();
    prompt.userChoice.then(function () {
      state.deferredInstall = null;
      renderInstallRow();
    });
  }

  /* ------------------------------------------------------- تشغيل الإشعارات */

  function activate() {
    if (state.busy) return;
    if (!selectedCount()) {
      status('اختار فريق أو بطولة الأول.', 'warn');
      return;
    }
    if (!supportsPush()) {
      status('المتصفح ده مش بيدعم إشعارات الويب.', 'warn');
      return;
    }
    if (isIOS() && !isStandalone()) {
      status('ضيف الموقع للشاشة الرئيسية الأول (زر المشاركة ← إضافة إلى الشاشة الرئيسية)، وبعدها افتحه من الأيقونة وفعّل الإشعارات.', 'warn');
      return;
    }
    if (!configured()) {
      status('الإشعارات لسه مش متظبطة على السيرفر.', 'warn');
      return;
    }

    state.busy = true;
    refreshFoot();
    status('بنجهّز الإشعارات…');

    (async function () {
      var perm = Notification.permission;
      if (perm === 'default') {
        // الطلب لازم يكون جوه ضغطة المستخدم، وبعد ما اختار حاجة
        perm = await Notification.requestPermission();
      }
      state.permission = perm;
      if (perm !== 'granted') {
        throw new Error(perm === 'denied'
          ? 'الإشعارات مرفوضة. من إعدادات المتصفح: الأيقونة اللي جنب العنوان ← الإشعارات ← السماح.'
          : 'مفيش إذن إشعارات. جرّب تاني واختار "السماح".');
      }

      // Wait for any page-load repair, then save the explicit selections.
      if (pushSync) await pushSync.catch(function () {});
      await reconcileSubscription(true);
      status('تمام. هنبعتلك إشعار مع كل هدف للفريق أو البطولة اللي اخترتها.', 'ok');
      refreshFoot();
    })()
      .catch(function (err) {
        status((err && err.message) || 'حصلت مشكلة. جرّب تاني.', 'warn');
      })
      .then(function () {
        state.busy = false;
        refreshFoot();
      });
  }


  // Record the endpoint and preferences only after the server accepts them.
  var pushSync = null;

  function clearSubscriptionState() {
    state.subscribed = false;
    try {
      localStorage.removeItem(LS_SUB);
      localStorage.removeItem(LS_SYNC);
    } catch (err) { /* storage unavailable */ }
    refreshFoot();
  }

  function pendingRetirements() {
    try {
      var value = JSON.parse(localStorage.getItem(LS_RETIRE) || '[]');
      return Array.isArray(value) ? value.filter(function (ep) {
        return typeof ep === 'string' && ep.indexOf('https://') === 0;
      }) : [];
    } catch (err) { return []; }
  }

  async function retireReplacedEndpoints(current) {
    var pending = pendingRetirements();
    for (var i = 0; i < pending.length; i += 1) {
      var ep = pending[i];
      if (ep === current) continue;
      try {
        var res = await fetch(workerBase() + '/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'omit',
          body: JSON.stringify({ endpoint: ep })
        });
        if (res.ok) {
          localStorage.setItem(LS_RETIRE, JSON.stringify(pendingRetirements().filter(function (value) { return value !== ep; })));
        }
      } catch (err) { /* retry cleanup next load without posting the subscription again */ }
    }
  }

  async function reconcileSubscription(force) {
    if (!configured() || !supportsPush() || !selectedCount()) return;
    if (Notification.permission !== 'granted' || (isIOS() && !isStandalone())) return;
    var reg = await registerSW();
    if (!reg) throw new Error('تعذّر تشغيل الإشعارات على الجهاز ده.');
    reg = await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription();
    var prefs = { c: state.prefs.c.slice(), t: state.prefs.t.slice() };
    var hash = prefsHash(prefs);
    var lastEndpoint = '';
    var lastHash = '';
    try {
      lastEndpoint = localStorage.getItem(LS_ENDPOINT) || '';
      lastHash = localStorage.getItem(LS_SYNC) || '';
    } catch (err) { /* check with the server when storage is unavailable */ }
    if (!force && state.subscribed && sub && sub.endpoint === lastEndpoint && hash === lastHash) {
      await retireReplacedEndpoints(sub.endpoint);
      return;
    }
    if (!sub || sub.endpoint !== lastEndpoint) clearSubscriptionState();

    // One retry only: if the server rejects the endpoint as stale, replace it.
    for (var attempt = 0; attempt < 2; attempt += 1) {
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: b64urlToBytes(CFG.vapidPublicKey)
        });
      }
      var res = await fetch(workerBase() + '/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ subscription: sub.toJSON(), prefs: prefs })
      });
      if (res.ok) {
        savePrefs();
        try {
          var pending = pendingRetirements().filter(function (ep) { return ep !== sub.endpoint; });
          if (lastEndpoint && lastEndpoint !== sub.endpoint && pending.indexOf(lastEndpoint) < 0) pending.push(lastEndpoint);
          localStorage.setItem(LS_RETIRE, JSON.stringify(pending));
          localStorage.setItem(LS_ENDPOINT, sub.endpoint);
          localStorage.setItem(LS_SYNC, hash);
          localStorage.setItem(LS_SUB, '1');
        } catch (err) { /* storage unavailable */ }
        state.subscribed = true;
        refreshFoot();
        await retireReplacedEndpoints(sub.endpoint);
        return;
      }
      if (res.status === 410 || res.status === 404) {
        clearSubscriptionState();
        // A route-wide 404 may persist. Don't mint endpoints indefinitely.
        if (attempt === 0) {
          await sub.unsubscribe();
          sub = null;
          continue;
        }
      }
      throw new Error('السيرفر رفض الاشتراك (' + res.status + '). جرّب تاني بعد شوية.');
    }
  }

  function syncIfChanged(force) {
    if (pushSync || state.busy) return pushSync;
    pushSync = reconcileSubscription(force).catch(function () {
      /* A later page load can retry; never interrupt the page. */
    }).then(function () {
      pushSync = null;
    });
    return pushSync;
  }

  /* ------------------------------------------------------------- التشغيل */

  function wireTriggers() {
    var triggers = document.querySelectorAll('[data-pwa-open]');
    Array.prototype.forEach.call(triggers, function (btn) {
      btn.hidden = false;
      btn.addEventListener('click', function (event) {
        event.preventDefault();
        open();
      });
    });
    var inst = document.querySelectorAll('[data-pwa-install]');
    Array.prototype.forEach.call(inst, function (btn) {
      btn.addEventListener('click', function (event) {
        event.preventDefault();
        if (state.deferredInstall) install();
        else open();
      });
    });
  }

  function init() {
    loadPrefs();
    if (state.permission !== 'granted' && state.subscribed) clearSubscriptionState();
    wireTriggers();
    if (document.getElementById('pwa-picked')) renderSummary();
    registerSW().then(function () {
      syncIfChanged();
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', function (event) {
        var data = event.data || {};
        if (data.type === 'resubscribe-needed') {
          syncIfChanged(true);
        }
      });
    }

    self.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      state.deferredInstall = event;
      renderInstallRow();
      var btn = document.querySelector('[data-pwa-install]');
      if (btn) btn.hidden = false;
    });

    self.addEventListener('appinstalled', function () {
      state.deferredInstall = null;
      renderInstallRow();
      document.documentElement.setAttribute('data-pwa-installed', '1');
    });

    document.documentElement.setAttribute('data-pwa', 'ready');
  }

  self.ALMALAB_PWA_UI = {
    open: open,
    install: install,
    prefs: function () {
      return state.prefs;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
