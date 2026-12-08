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
