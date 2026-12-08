// ============================================================================
// التحديث اللحظي للنتائج — يشتغل على أي صفحة فيها مباريات جارية
// ----------------------------------------------------------------------------
// بيلم كل الصفوف اللي حالتها live وقت البناء (data-mid + data-state="live")
// وبيحدّث النتيجة والدقيقة في مكانها كل ٣٠ ثانية من /api/live.
// على صفحة المباراة بيحدّث كمان نتيجة الهيرو، وسطر الحالة في جدول التفاصيل،
// والجملة اللي في "عن المباراة"، وعنوان التاب — عشان مفيش رقم قديم يفضل
// مكتوب جنب رقم جديد على نفس الشاشة.
// الطلب واحد لكل صفحة (لغاية ٢٠ معرّف في الطلب)، ولو الطلب فشل بنسيب
// آخر نتيجة ظاهرة زي ما هي — مفيش رسالة خطأ ومفيش رفة.
// أي رد أقدم من آخر رد اتاخد منه تحديث بيتجاهل، والدقيقة مبتنقصش.
// لما المباراة تخلص: الصف بيثبت على النتيجة النهائية وبطاقة "انتهت" وبيتوقف عن السؤال.
// ============================================================================
(() => {
  const POLL_MS = 30000;
  const MAX_IDS = 20;

  // صفحة المباراة: نتيجة ودقيقة في الهيرو + ملاحظة آخر تحديث
  const hero = document.querySelector('.hero[data-mid]');
  const heroTarget = hero && hero.dataset.state === 'live'
    ? {
        id: hero.dataset.mid,
        scoreEl: document.querySelector('[data-live="score"]'),
        minEl: document.querySelector('[data-live="minute"]'),
        note: document.querySelector('[data-live-note]')
      }
    : null;

  // نفس الرقم مكتوب كمان في جدول التفاصيل وفي فقرة "عن المباراة" وفي عنوان التاب
  const factsEl = document.querySelector('[data-live-facts]');
  const proseEl = document.querySelector('[data-live-prose]');

  // أي صف مباراة جارية على الصفحة (الرئيسية، صفحات الأيام، النتائج، صفحة البطولة)
  const rowTargets = Array.from(document.querySelectorAll('[data-mid][data-state="live"]')).map((li) => ({
    id: li.getAttribute('data-mid'),
    li,
    scoreEl: li.querySelector('[data-live-score]'),
    minEl: li.querySelector('[data-live-min]'),
    koEl: li.querySelector('[data-live-ko]')
  }));

  const targets = [...(heroTarget ? [heroTarget] : []), ...rowTargets].filter((t) => t && t.id);
  if (!targets.length) return;

  const timeFmt = new Intl.DateTimeFormat('ar-EG', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Cairo'
  });

  const live = new Set(targets.map((t) => t.id));
  // آخر "at" اتاخد منه تحديث — أي رد أقدم منه بيتجاهل تمامًا
  let lastAt = 0;

  const minuteText = (m) => {
    if (m.state === 'finished') return 'انتهت';
    if (m.label === 'HT') return 'بين الشوطين';
    if (m.minute !== null && m.minute !== undefined) return `الدقيقة ${m.minute}`;
    if (m.label) return String(m.label);
    return 'مباشر';
  };

  // نتيجة على شكل عناصر منفصلة باتجاه rtl: البيت الأول فيقع على اليمين
  const scoreHtml = (s) =>
    `<span>${Number(s.home)}</span><span class="sd">-</span><span>${Number(s.away)}</span>`;

  const factsHtml = (m) => {
    if (m.state === 'finished') {
      return `انتهت${m.score ? `: <span class="sc sc-inline">${scoreHtml(m.score)}</span>` : ''}`;
    }
    const bits = ['مباشر الآن'];
    if (m.label === 'HT') bits.push('بين الشوطين');
    else if (typeof m.minute === 'number') bits.push(`الدقيقة ${m.minute}`);
    if (m.score) bits.push(`<span class="sc sc-inline">${scoreHtml(m.score)}</span>`);
    return bits.join(' · ');
  };

  const proseText = (m) => {
    if (!m.score) return '';
    let out = `النتيجة الحالية ${m.score.home} مقابل ${m.score.away}`;
    if (typeof m.minute === 'number') out += ` (الدقيقة ${m.minute})`;
    else if (m.label === 'HT') out += ' (بين الشوطين)';
    return `${out}.`;
  };

  const applyScore = (target, m) => {
    if (!m.score) return;
    const html = scoreHtml(m.score);
    if (target.scoreEl) {
      target.scoreEl.innerHTML = html;
      return;
    }
    if (target.koEl) {
      // المباراة كانت لسه مبدوءة وقت البناء: نحوّل خانة التوقيت لخانة نتيجة
      const span = document.createElement('span');
      span.className = 'sc';
      span.setAttribute('data-live-score', '');
      span.innerHTML = html;
      target.koEl.replaceWith(span);
      target.scoreEl = span;
      target.koEl = null;
    }
  };

  const applyFinished = (target) => {
    if (target.li) {
      target.li.classList.remove('is-live');
      target.li.classList.add('is-done');
      target.li.setAttribute('data-state', 'finished');
      const pill = target.minEl;
      if (pill) {
        pill.classList.remove('live-pill');
        pill.classList.add('st');
        pill.removeAttribute('data-live-min');
        pill.textContent = 'انتهت';
      }
    }
  };

  const applyHero = (m) => {
    if (factsEl) factsEl.innerHTML = factsHtml(m);
    if (proseEl) proseEl.textContent = proseText(m);
    if (m.state === 'finished') {
      // المباراة خلصت: نشيل وعد التحديث اللحظي ونقلب الشارة لـ"انتهت"
      const note = document.querySelector('[data-live-note]');
      if (note) note.remove();
      const pill = document.querySelector('.hero .live-pill');
      if (pill) {
        pill.classList.remove('live-pill');
        pill.classList.add('st');
        pill.removeAttribute('data-live');
        pill.textContent = 'انتهت';
      }
    }
    if (hero && hero.dataset.brand && m.score) {
      const tail = m.state === 'finished' ? 'انتهت المباراة' : 'النتيجة مباشرة';
      document.title = `${hero.dataset.home} ${Number(m.score.home)} - ${Number(m.score.away)} ${hero.dataset.away}: ${tail} | ${hero.dataset.brand}`;
    }
  };

  const tick = async () => {
    if (document.hidden) return;
    const ids = [...live];
    if (!ids.length) {
      clearInterval(timer);
      return;
    }
    for (let i = 0; i < ids.length; i += MAX_IDS) {
      const chunk = ids.slice(i, i + MAX_IDS);
      try {
        const res = await fetch(`/api/live?ids=${chunk.join(',')}`, {
          headers: { Accept: 'application/json' },
          credentials: 'omit'
        });
        if (!res.ok) continue;
        const data = await res.json();
        const at = Date.parse(data.at || '') || 0;
        if (at && at <= lastAt) continue; // نسخة أقدم من اللي معروض: منسيبش القيمة ترجع لورا
        if (at) lastAt = at;
        const matches = data.matches || {};
        let anyFinished = false;
        for (const target of targets) {
          if (!chunk.includes(target.id)) continue;
          const m = matches[target.id];
          if (!m) continue;
          // الدقيقة مبتنقصش: لو الرد أقدم في الدقيقة منسيبش اللي ظاهر خالص
          const numeric = typeof m.minute === 'number';
          const backwards = numeric && typeof target.lastMin === 'number' && m.minute < target.lastMin;
          if (backwards) continue;
          applyScore(target, m);
          if (target.minEl) target.minEl.textContent = minuteText(m);
          if (numeric) target.lastMin = m.minute;
          if (target.note) target.note.textContent = `آخر تحديث ${timeFmt.format(new Date(data.at))} بتوقيت القاهرة.`;
          if (target === heroTarget) applyHero(m);
          if (m.state === 'finished') {
            applyFinished(target);
            live.delete(target.id);
            anyFinished = true;
          }
        }
      } catch {
        /* الشبكة وقعت؟ نسيب آخر نتيجة ظاهرة زي ما هي */
      }
    }
  };

  const timer = setInterval(tick, POLL_MS);
  // أول طلب فورًا عند التحميل: الصفحة بتطلع بشرطة مش برقم قديم،
  // وأول رد بيملاها في نفس اللحظة.
  tick();
  // رجوع التاب للمقدمة أو رجوع الصفحة من الـ bfcache: تحديث فوري
  // بدل ما المستخدم يفضل شايف نتيجة قديمة لحد الدورة الجاية.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) tick();
  });
})();
