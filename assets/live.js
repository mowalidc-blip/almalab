// ============================================================================
// تحديث نتيجة المباراة الجارية بدون ريفريش
// ----------------------------------------------------------------------------
// بيشتغل فقط على صفحة مباراة حالتها live وقت البناء. بيسأل /api/live كل ٣٠ ثانية
// وبيحدّث النتيجة والدقيقة، وبيوقف لوحده لما المباراة تخلص.
// ============================================================================
(() => {
  const box = document.querySelector('.sec-pred[data-match]');
  if (!box) return;
  const id = box.dataset.match;
  if (box.dataset.state !== 'live') return;

  const scoreEl = document.querySelector('[data-live="score"]');
  const minEl = document.querySelector('[data-live="minute"]');
  const note = document.querySelector('[data-live-note]');
  const timeFmt = new Intl.DateTimeFormat('ar-EG', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Cairo'
  });

  let timer = null;
  let stopped = false;

  const tick = async () => {
    if (document.hidden || stopped) return;
    try {
      const res = await fetch(`/api/live?ids=${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      const data = await res.json();
      const m = (data.matches || {})[id];
      if (!m) return;

      if (m.score && scoreEl) scoreEl.innerHTML = `<bdi>${m.score.home} - ${m.score.away}</bdi>`;
      if (minEl) {
        if (m.state === 'finished') minEl.textContent = 'انتهت';
        else if (m.minute) minEl.textContent = `الدقيقة ${m.minute}`;
        else if (m.label) minEl.textContent = m.label;
      }
      if (note) note.textContent = `آخر تحديث ${timeFmt.format(new Date(data.at))} بتوقيت القاهرة.`;

      if (m.state === 'finished') {
        stopped = true;
        if (timer) clearInterval(timer);
        if (note) note.textContent += ' التفاصيل الكاملة (الأحداث والتشكيل) تظهر بعد تحديث البيانات القادم.';
      }
    } catch {}
  };

  timer = setInterval(tick, 30000);
  setTimeout(tick, 4000);
})();
