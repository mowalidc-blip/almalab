/* الملعب — سكربت صغير: يوسّط اليوم النشط في شريط الأيام، ويبعت نموذج التواصل.
   لا تحليلات، لا تتبّع، ولا أي مكتبة. */
(function () {
  var strip = document.getElementById('dates');
  if (strip) {
    var active = strip.querySelector('[aria-current="date"]');
    if (active) {
      try {
        active.scrollIntoView({ inline: 'center', block: 'nearest' });
      } catch (e) {
        strip.scrollLeft = 0;
      }
    }
  }

  var form = document.getElementById('contact-form');
  if (!form) return;

  var body = form.querySelector('.form-body');
  var done = form.querySelector('.form-done');
  var status = form.querySelector('.form-status');
  var btn = form.querySelector('button[type="submit"]');
  var btnHtml = btn ? btn.innerHTML : '';

  function fail(msg) {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = btnHtml;
    }
    if (status) {
      status.className = 'form-status is-err';
      status.textContent = msg;
    }
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (status) {
      status.className = 'form-status';
      status.textContent = '';
    }
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    var data = {};
    new FormData(form).forEach(function (v, k) { data[k] = v; });
    if (data._honey) return; // فخ الروبوتات: الحقل المخفي لا يملأه إنسان

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'جارٍ الإرسال…';
    }

    fetch(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data)
    })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (out) {
        var ok = out && (out.success === true || out.success === 'true');
        if (!ok) throw new Error('rejected');
        if (body) body.hidden = true;
        if (done) {
          done.hidden = false;
          try { done.focus(); } catch (e) {}
        }
      })
      .catch(function () {
        fail('حصلت مشكلة وإحنا بنبعت الرسالة. جرّب تاني، أو راسلنا على واتساب.');
      });
  });
})();


/* مباريات فريقي — فلتر بسيط بيتبني من الصفحة نفسها ويُحفظ في المتصفح.
   مفيش طلبات ولا تتبّع: بيخفي الصفوف اللي مش للفريق المختار. */
(function () {
  var comps = [].slice.call(document.querySelectorAll('.comp'));
  if (!comps.length) return;

  var teams = [];
  var seen = {};
  comps.forEach(function (c) {
    [].slice.call(c.querySelectorAll('.m .side .tn')).forEach(function (t) {
      var n = (t.textContent || '').trim();
      if (n && !seen[n]) { seen[n] = 1; teams.push(n); }
    });
  });
  if (teams.length < 4) return;
  teams.sort(function (a, b) { return a.localeCompare(b, 'ar'); });

  var bar = document.createElement('div');
  bar.className = 'myteam';
  var sel = document.createElement('select');
  sel.className = 'myteam-sel';
  sel.id = 'myteam-sel';
  sel.setAttribute('aria-label', 'اختار فريقك');
  var o0 = document.createElement('option');
  o0.value = '';
  o0.textContent = 'كل المباريات';
  sel.appendChild(o0);
  teams.forEach(function (n) {
    var o = document.createElement('option');
    o.value = n;
    o.textContent = n;
    sel.appendChild(o);
  });
  var lab = document.createElement('label');
  lab.className = 'myteam-l';
  lab.setAttribute('for', 'myteam-sel');
  lab.textContent = 'مباريات فريقي';
  var count = document.createElement('span');
  count.className = 'myteam-n';
  var clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'myteam-x';
  clear.textContent = 'مسح';
  clear.hidden = true;
  bar.appendChild(lab);
  bar.appendChild(sel);
  bar.appendChild(count);
  bar.appendChild(clear);
  comps[0].parentNode.insertBefore(bar, comps[0]);

  var KEY = 'almalab.team';

  function apply(team) {
    var shown = 0;
    comps.forEach(function (c) {
      var any = 0;
      [].slice.call(c.querySelectorAll('.m')).forEach(function (m) {
        var hit = !team || [].slice.call(m.querySelectorAll('.side .tn')).some(function (t) {
          return (t.textContent || '').trim() === team;
        });
        m.classList.toggle('is-hide', !hit);
        if (hit) any++;
      });
      c.classList.toggle('is-hide', !any);
      shown += any;
    });
    if (team) {
      count.textContent = shown ? shown + ' مباراة' : 'مفيش مباراة للفريق ده النهارده';
      clear.hidden = false;
    } else {
      count.textContent = '';
      clear.hidden = true;
    }
  }

  function restore() {
    var saved = '';
    try { saved = localStorage.getItem(KEY) || ''; } catch (e) {}
    if (saved && seen[saved]) {
      sel.value = saved;
      apply(saved);
    }
  }

  sel.addEventListener('change', function () {
    var v = sel.value;
    try {
      if (v) localStorage.setItem(KEY, v);
      else localStorage.removeItem(KEY);
    } catch (e) {}
    apply(v);
  });
  clear.addEventListener('click', function () {
    sel.value = '';
    try { localStorage.removeItem(KEY); } catch (e) {}
    apply('');
  });

  restore();
})();
