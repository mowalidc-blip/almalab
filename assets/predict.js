// ============================================================================
// توقع النتيجة — الواجهة
// ----------------------------------------------------------------------------
// الأرقام كلها جاية من /api/predict. لو الدالة مش متاحة أو مش مفعّلة،
// الصفحة بتقول كده صريح وما بتعرضش أي نسبة ولا عدد من عندها.
// ============================================================================
(() => {
  const box = document.querySelector('.sec-pred[data-match]');
  if (!box) return;

  const matchId = box.dataset.match;
  const home = box.dataset.home || '';
  const away = box.dataset.away || '';
  const buttons = Array.from(box.querySelectorAll('[data-pick]'));
  const msg = box.querySelector('[data-pred-msg]');
  const split = box.querySelector('[data-pred-split]');
  const countEl = box.querySelector('[data-pred-count]');
  const lead = box.querySelector('.pred-lead');

  const pickLabel = (p) => (p === 'H' ? `فوز ${home}` : p === 'A' ? `فوز ${away}` : 'تعادل');

  const setMsg = (text, cls) => {
    if (!msg) return;
    msg.textContent = text || '';
    msg.className = 'pred-msg' + (cls ? ' ' + cls : '');
  };

  const lockButtons = (locked) => {
    buttons.forEach((b) => { b.disabled = locked; });
  };

  const markPick = (pick) => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', b.dataset.pick === pick ? 'true' : 'false'));
  };

  const renderCounts = (p) => {
    if (!split) return;
    if (!p.total) {
      split.hidden = true;
      if (countEl) countEl.textContent = '';
      return;
    }
    const pct = (n) => (p.total ? Math.max(0, Math.round((n / p.total) * 100)) : 0);
    split.hidden = false;
    split.innerHTML =
      `<div class="pred-split-bar" role="img" aria-label="توزيع التوقعات">` +
      `<span class="is-h" style="width:${pct(p.counts.H)}%"></span>` +
      `<span class="is-d" style="width:${pct(p.counts.D)}%"></span>` +
      `<span class="is-a" style="width:${pct(p.counts.A)}%"></span>` +
      `</div>` +
      `<div class="pred-split-legend"><span>${p.counts.H} ${escapeHtml(home)}</span><span>${p.counts.D} تعادل</span><span>${p.counts.A} ${escapeHtml(away)}</span></div>`;
    if (countEl) countEl.textContent = `${p.total} توقعوا`;
  };

  const renderSettled = (p) => {
    const resultLabel = pickLabel(p.result);
    lockButtons(true);
    if (lead) lead.textContent = `انتهت المباراة: ${resultLabel}.`;
    if (!p.myPick) {
      setMsg(p.total ? `النتيجة النهائية: ${resultLabel}.` : 'النتيجة النهائية: ' + resultLabel + '.');
      return;
    }
    markPick(p.myPick);
    if (p.myCorrect) {
      box.classList.add('is-celebrate');
      msg.className = 'pred-msg is-ok';
      msg.innerHTML = `<span class="pred-result"><span class="tick">${TICK}</span>توقعك صح: ${escapeHtml(pickLabel(p.myPick))}</span>`;
    } else {
      setMsg(`توقعك: ${pickLabel(p.myPick)} — والنتيجة ${resultLabel}.`, 'is-bad');
    }
    const share = document.createElement('a');
    share.className = 'share-btn pred-share';
    share.target = '_blank';
    share.rel = 'noopener nofollow';
    share.href = 'https://wa.me/?text=' + encodeURIComponent(
      `توقعت ${pickLabel(p.myPick)} في مباراة ${home} ضد ${away} — ${p.myCorrect ? 'وطلعت صح ✓' : 'وطلعت غلط'}\n${location.href}`
    );
    share.textContent = 'شارك توقعك';
    msg.appendChild(document.createTextNode(' '));
    msg.appendChild(share);
  };

  const renderPercentage = (p) => {
    if (!p.result || !p.total) return;
    const line = document.createElement('p');
    line.className = 'sec-note pred-pct';
    line.textContent = `${p.pct}% توقعوا صح (${p.correct} من ${p.total})`;
    box.appendChild(line);
  };

  const render = (p) => {
    renderCounts(p);
    if (p.result) {
      renderSettled(p);
      renderPercentage(p);
      return;
    }
    const locked = p.status === 'live' || (p.kickoff && Date.parse(p.kickoff) <= Date.now());
    lockButtons(locked);
    if (p.myPick) markPick(p.myPick);
    if (locked) {
      if (lead) lead.textContent = 'المباراة انطلقت، والتوقع مقفول.';
      setMsg(p.myPick ? `توقعك المحفوظ: ${pickLabel(p.myPick)}` : 'ما سجّلتش توقع على المباراة دي قبل انطلاقها.');
    } else if (p.myPick) {
      setMsg(`توقعك محفوظ: ${pickLabel(p.myPick)}. تقدر تغيّره لحد ما المباراة تبدأ.`, 'is-ok');
    } else {
      setMsg('');
    }
  };

  const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const post = async (pick) => {
    buttons.forEach((b) => { b.disabled = true; });
    try {
      const res = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ match: matchId, pick })
      });
      if (res.status === 409) { setMsg('التوقع مقفول، المباراة بدأت.', 'is-bad'); lockButtons(true); return; }
      if (!res.ok) throw new Error(String(res.status));
      render(await res.json());
    } catch (e) {
      setMsg('تعذّر حفظ التوقع الآن. جرّب تاني بعد شوية.', 'is-bad');
      buttons.forEach((b) => { b.disabled = false; });
    }
  };

  buttons.forEach((b) => b.addEventListener('click', () => post(b.dataset.pick)));

  (async () => {
    try {
      const res = await fetch(`/api/predict?match=${encodeURIComponent(matchId)}`, { headers: { Accept: 'application/json' } });
      if (res.status === 503) {
        lockButtons(true);
        setMsg('التوقعات مش مفعّلة على النسخة دي من الموقع.');
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      render(await res.json());
    } catch (e) {
      setMsg('تعذّر تحميل التوقعات الآن.');
    }
  })();
})();
