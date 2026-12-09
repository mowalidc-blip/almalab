// ============================================================================
// التحديث اللحظي للنتائج — يشتغل على أي صفحة فيها مباريات لسه ما خلصتش
// ----------------------------------------------------------------------------
// الصفحة بتتبني مرة في اليوم، فكل مباراة بتتولد بالحالة اللي كانت عليها وقت
// البناء: "لم تبدأ". النسخة القديمة كانت بتسأل بس عن الصفوف اللي كانت جارية
// وقت البناء، يعني صفحة اتبنت الصبح كانت بتفضل طول اليوم من غير نتيجة ومن غير
// تحديث. دلوقتي بنسأل عن كل صف لسه ما خلصش: أول ما الرد يقول إن الماتش بدأ
// بنحوّل خانة التوقيت لنتيجة ونغيّر الحالة لدقيقة الماتش، ولما يخلص بنثبت
// النتيجة النهائية وبطاقة "انتهت" وبنبطّل نسأل عنه.
//
// نفس الكلام على صفحة المباراة: الهيرو وسطر "الحالة" في التفاصيل وعنوان التاب.
//
// الطلب واحد لكل صفحة (لغاية ٢٠ معرّف في الطلب)، كل ٣٠ ثانية، والباج بيوقف
// وهو مخفي. لو الطلب فشل بنسيب آخر نتيجة ظاهرة زي ما هي. أي رد أقدم من آخر
// رد اتاخد منه تحديث بيتجاهل، والدقيقة مبتنقصش.
// ============================================================================
(() => {
  const POLL_MS = 30000;
  const MAX_IDS = 20;

  const pick = (el, sels) => {
    for (let i = 0; i < sels.length; i++) {
      const x = el.querySelector(sels[i]);
      if (x) return x;
    }
    return null;
  };

  // صفحة المباراة: الهيرو
  const heroEl = document.querySelector('.hero[data-mid]');
  // الهيرو بيدخل القائمة لو الماتش لسه ما خلصش، أو لو الصفحة اتبنت بنتيجة مؤقتة
  // (شرطات) — في الحالة دي بنعبّيها مرة واحدة من الـ API.
  const heroPlaceholder = heroEl ? !!heroEl.querySelector('.fmid .ph') : false;
  const heroState = heroEl ? heroEl.getAttribute('data-state') : null;
  const hero = heroEl && (heroState !== 'finished' || heroPlaceholder)
    ? {
        id: heroEl.getAttribute('data-mid'),
        el: heroEl,
        scoreEl: pick(heroEl, ['[data-live="score"]', '.fmid .sc']),
        koEl: pick(heroEl, ['[data-live-ko]', '.fmid .fs.is-ko']),
        pillEl: pick(heroEl, ['[data-live="minute"]', '.fmid .live-pill', '.fmid .st']),
        note: document.querySelector('[data-live-note]'),
        factsEl: document.querySelector('[data-live-facts]'),
        proseEl: document.querySelector('[data-live-prose]'),
        builtState: heroState
      }
    : null;

  // أي صف مباراة لسه ما خلصش (الرئيسية، صفحات الأيام، النتائج، صفحة البطولة)
  const rows = Array.from(document.querySelectorAll('li[data-mid][data-state]'))
    .filter((li) => li.getAttribute('data-state') !== 'finished')
    .map((li) => ({
      id: li.getAttribute('data-mid'),
      li,
      scoreEl: pick(li, ['[data-live-score]']),
      koEl: pick(li, ['[data-live-ko]', '.kot']),
      pillEl: pick(li, ['[data-live-min]', '[data-live-state]', '.st'])
    }));

  const targets = rows.slice();
  if (hero) targets.push(hero);
  if (!targets.length) return;

  const ids = new Set(targets.map((t) => t.id));
  // آخر "at" اتاخد منه تحديث — أي رد أقدم منه بيتجاهل تمامًا
  let lastAt = 0;

  const timeFmt = new Intl.DateTimeFormat('ar-EG', {
    hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Cairo'
  });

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

  // المباراة كانت مبدوءة أو لسه: نحوّل خانة التوقيت لخانة نتيجة
  const paintScore = (t, s) => {
    if (!s) return;
    if (t.scoreEl) {
      t.scoreEl.innerHTML = scoreHtml(s);
      return;
    }
    if (!t.koEl) return;
    const span = document.createElement('span');
    span.className = 'sc';
    span.setAttribute('data-live-score', '');
    span.innerHTML = scoreHtml(s);
    t.koEl.replaceWith(span);
    t.scoreEl = span;
    t.koEl = null;
  };

  const paintPill = (t, text, kind) => {
    const el = t.pillEl;
    if (!el) return;
    if (kind === 'live') {
      el.className = 'live-pill';
      el.setAttribute('data-live-min', '');
      el.removeAttribute('data-live-state');
    } else {
      el.className = 'st';
      el.removeAttribute('data-live-min');
      el.setAttribute('data-live-state', '');
    }
    el.textContent = text;
  };

  // سطر "الحالة" في جدول التفاصيل على صفحة المباراة
  const setFactStatus = (text) => {
    const dl = document.querySelector('dl.facts');
    if (!dl) return;
    const dts = dl.querySelectorAll('dt');
    for (let i = 0; i < dts.length; i++) {
      if (dts[i].textContent.trim() === 'الحالة') {
        const dd = dts[i].parentNode.querySelector('dd');
        if (dd) dd.textContent = text;
      }
    }
  };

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

  const paintTitle = (m) => {
    if (!hero || !m.score) return;
    const h = hero.el.getAttribute('data-home') || '';
    const a = hero.el.getAttribute('data-away') || '';
    const b = hero.el.getAttribute('data-brand') || '';
    const tail = m.state === 'finished' ? 'انتهت المباراة' : 'النتيجة مباشرة';
    document.title = `${h} ${Number(m.score.home)} - ${Number(m.score.away)} ${a}: ${tail}${b ? ` | ${b}` : ''}`;
  };

  const applyHero = (m, at) => {
    if (hero.factsEl) hero.factsEl.innerHTML = factsHtml(m);
    if (hero.proseEl) hero.proseEl.textContent = proseText(m);
    if (hero.note && at) hero.note.textContent = `آخر تحديث ${timeFmt.format(new Date(at))} بتوقيت القاهرة.`;
    if (m.state === 'finished') {
      setFactStatus(m.score ? `انتهت · ${m.score.home} مقابل ${m.score.away}` : 'انتهت');
      const note = document.querySelector('[data-live-note]');
      if (note) note.remove();
      const pill = hero.el.querySelector('.live-pill');
      if (pill) {
        pill.classList.remove('live-pill');
        pill.classList.add('st');
        pill.removeAttribute('data-live');
        pill.textContent = 'انتهت';
      }
    } else if (m.label === 'HT') {
      setFactStatus('بين الشوطين');
    } else if (typeof m.minute === 'number') {
      setFactStatus(`مباشر · الدقيقة ${m.minute}`);
    } else {
      setFactStatus('مباشر الآن');
    }
    paintTitle(m);
  };

  const apply = (t, m) => {
    if (m.state === 'upcoming' || m.state === 'unknown') return;
    const live = m.state === 'live';
    const done = m.state === 'finished';
    paintScore(t, m.score);
    if (live) {
      paintPill(t, minuteText(m), 'live');
      if (t.li) {
        t.li.classList.add('is-live');
        t.li.classList.remove('is-done');
        t.li.setAttribute('data-state', 'live');
      }
      if (typeof m.minute === 'number') t.lastMin = m.minute;
      return;
    }
    if (done) {
      paintPill(t, 'انتهت', 'done');
      if (t.li) {
        t.li.classList.remove('is-live');
        t.li.classList.add('is-done');
        t.li.setAttribute('data-state', 'finished');
      }
    } else {
      paintPill(t, m.state === 'postponed' ? 'أُجّلت' : m.state === 'cancelled' ? 'أُلغيت' : 'توقفت', 'done');
      if (t.li) t.li.setAttribute('data-state', m.state);
    }
    ids.delete(t.id);
  };

  const tick = async () => {
    if (document.hidden) return;
    const list = [...ids];
    if (!list.length) {
      clearInterval(timer);
      return;
    }
    for (let i = 0; i < list.length; i += MAX_IDS) {
      const chunk = list.slice(i, i + MAX_IDS);
      try {
        const res = await fetch(`/api/live?ids=${chunk.join(',')}`, {
          headers: { Accept: 'application/json' },
          credentials: 'omit'
        });
        if (!res.ok) continue;
        const data = await res.json();
        const at = Date.parse(data.at || '') || 0;
        if (at && at <= lastAt) continue; // نسخة أقدم من اللي معروض
        if (at) lastAt = at;
        const matches = data.matches || {};
        for (const t of targets) {
          if (!chunk.includes(t.id)) continue;
          const m = matches[t.id];
          if (!m) continue;
          // الدقيقة مبتنقصش
          const numeric = typeof m.minute === 'number';
          if (numeric && typeof t.lastMin === 'number' && m.minute < t.lastMin) continue;
          apply(t, m);
          if (t === hero && hero.builtState !== 'finished') applyHero(m, at);
        }
      } catch {
        /* الشبكة وقعت؟ نسيب آخر نتيجة ظاهرة زي ما هي */
      }
    }
  };

  const timer = setInterval(tick, POLL_MS);
  tick();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) tick();
  });
})();
