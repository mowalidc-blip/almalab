// ============================================================================
// شريط الأخبار في الصفحة — بيجيب العناوين من /api/news ويعرضها،
// ولو مفيش أخبار أو الطلب فشل بيفضل الشريط مخفي (مفيش صندوق فاضي).
// العناوين بتتكتب كنص عادي (textContent) مش HTML، والرابط بيفتح المقال الأصلي.
// ============================================================================
(() => {
  const boxes = Array.from(document.querySelectorAll('[data-news]'));
  if (!boxes.length) return;

  const plural = (n, one, two, few, many) => {
    if (n === 1) return one;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return few;
    return many;
  };

  const relTime = (iso) => {
    if (!iso) return '';
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return '';
    const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (mins < 1) return 'الآن';
    if (mins < 60) return mins === 2 ? 'منذ دقيقتين' : `منذ ${mins} ${plural(mins, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return hours === 2 ? 'منذ ساعتين' : `منذ ${hours} ${plural(hours, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`;
    const days = Math.round(hours / 24);
    return days === 2 ? 'منذ يومين' : `منذ ${days} ${plural(days, 'يوم', 'يومين', 'أيام', 'يوم')}`;
  };

  const buildItem = (item) => {
    const li = document.createElement('li');
    li.className = 'news-i';
    const a = document.createElement('a');
    a.className = 'news-a';
    a.href = item.u;
    a.target = '_blank';
    a.rel = 'noopener noreferrer nofollow';
    if (item.img) {
      const img = document.createElement('img');
      img.className = 'news-img';
      img.src = item.img;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => img.remove());
      a.appendChild(img);
    }
    const txt = document.createElement('div');
    txt.className = 'news-txt';
    const h = document.createElement('span');
    h.className = 'news-t';
    h.textContent = item.t;
    const meta = document.createElement('span');
    meta.className = 'news-m';
    const src = document.createElement('span');
    src.className = 'news-s';
    src.textContent = item.s || '';
    meta.appendChild(src);
    const when = relTime(item.d);
    if (when) {
      const sep = document.createElement('span');
      sep.className = 'news-dot';
      sep.textContent = '·';
      const tm = document.createElement('span');
      tm.className = 'news-time';
      tm.textContent = when;
      meta.appendChild(sep);
      meta.appendChild(tm);
    }
    txt.appendChild(h);
    txt.appendChild(meta);
    a.appendChild(txt);
    li.appendChild(a);
    return li;
  };

  const load = async (box) => {
    const api = box.getAttribute('data-api') || '/api/news';
    const params = new URLSearchParams();
    const k = box.getAttribute('data-k') || '';
    const c = box.getAttribute('data-c') || '';
    if (k) params.set('k', k);
    if (c) params.set('c', c);
    if (![...params.keys()].length) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(`${api}?${params.toString()}`, {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
        credentials: 'omit'
      });
      if (!res.ok) return;
      const data = await res.json();
      const items = (data && Array.isArray(data.items) ? data.items : [])
        .filter((it) => it && it.t && /^https?:\/\//i.test(it.u || ''));
      if (!items.length) return;
      const list = box.querySelector('[data-news-list]');
      if (!list) return;
      list.textContent = '';
      for (const it of items) list.appendChild(buildItem(it));
      box.hidden = false;
    } catch {
      /* الشريط يفضل مخفي */
    } finally {
      clearTimeout(timer);
    }
  };

  boxes.forEach(load);
})();
