// ============================================================================
// /api/news — شريط أخبار من مصادر مسموح بإعادة استخدام عناوينها مع الإحالة
// ----------------------------------------------------------------------------
// المصادر:
//   مصراوي  — رياضة (RSS) : عنوان + صورة + وقت
//   اليوم السابع — أخبار الرياضة (298) وكرة عربية/عالمية (332) : عناوين وروابط فقط
//   ⚠ صور اليوم السابع ممنوعة صراحةً في شروطهم — لا نقرأ ولا نعرض أي صورة منهم.
//
// ما نعرضه: العنوان كما نُشر + اسم المصدر + الوقت النسبي + رابط المقال الأصلي.
// لا نعرض أي مقتطف ولا description ولا content:encoded.
//
// الطازجية: الدالة بتجيب الأخبار وقت الطلب وتخزنها في الذاكرة 12 دقيقة،
// ومعهد cache-control للـ CDN. لو مصدر فشل بنكمل بالباقي، ولو كلهم فشلوا
// بنرجع items فاضية والواجهة بتخفي الشريط بالكامل — مفيش صندوق فاضي.
// ============================================================================

const FEEDS = [
  {
    id: 'masrawy',
    source: 'مصراوي',
    url: 'https://www.masrawy.com/rss/feed/27/%D8%B1%D9%8A%D8%A7%D8%B6%D8%A9',
    images: true
  },
  {
    id: 'youm7-298',
    source: 'اليوم السابع',
    url: 'https://www.youm7.com/rss/SectionRss?SectionID=298',
    images: false
  },
  {
    id: 'youm7-332',
    source: 'اليوم السابع',
    url: 'https://www.youm7.com/rss/SectionRss?SectionID=332',
    images: false
  }
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TTL_MS = 12 * 60 * 1000;
const MAX_ITEMS = 6;
const FETCH_TIMEOUT = 7000;

let cache = { at: 0, items: [] };
let lastCounts = {};
let inflight = null;

// ---------------------------- أدوات نصية ----------------------------------
function decodeEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function stripTags(s) {
  // مهم: نفكّ الـCDATA الأول قبل ما نشيل الوسوم، وإلا العنوان كله يتمسح
  let out = String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  out = out.replace(/<[^>]*>/g, ' ');
  return decodeEntities(out).replace(/\s+/g, ' ').trim();
}

function normalize(s) {
  return String(s || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
}

// ------------------------------ التواريخ ----------------------------------
const AR_MONTHS = {
  يناير: 0, فبراير: 1, مارس: 2, ابريل: 3, أبريل: 3, مايو: 4, يونيو: 5, يوليو: 6,
  اغسطس: 7, أغسطس: 7, سبتمبر: 8, اكتوبر: 9, أكتوبر: 9, نوفمبر: 10, ديسمبر: 11
};

function parseArabicDate(raw) {
  let s = decodeEntities(raw).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  s = s.replace(/^[^0-9]*?(?=\d)/, '').trim(); // يشيل اسم اليوم (الثلاثاء،)
  const m = s.match(/(\d{1,2})\s+([^\s\d]+)\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*([صم]?)/);
  if (!m) return null;
  const month = AR_MONTHS[m[2]];
  if (month === undefined) return null;
  let hour = Number(m[4]);
  if (m[6] === 'م' && hour < 12) hour += 12;
  if (m[6] === 'ص' && hour === 12) hour = 0;
  const wall = Date.UTC(Number(m[3]), month, Number(m[1]), hour, Number(m[5]));
  const d = new Date(wall - cairoOffsetMinutes(new Date(wall)) * 60000);
  return Number.isNaN(d.getTime()) ? null : d;
}

// فرق توقيت القاهرة عن UTC بالدقائق (يتعامل مع التوقيت الصيفي تلقائيًا)
function cairoOffsetMinutes(date) {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Cairo', hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    });
    const p = Object.fromEntries(dtf.formatToParts(date).map((x) => [x.type, x.value]));
    const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute));
    return Math.round((asUtc - date.getTime()) / 60000);
  } catch {
    return 120;
  }
}

function parseDate(raw) {
  const s = decodeEntities(raw).trim();
  if (!s) return null;
  const direct = new Date(s);
  if (!Number.isNaN(direct.getTime())) return direct;
  return parseArabicDate(s);
}

// ------------------------------ قراءة RSS ---------------------------------
function pick(re, block) {
  const m = block.match(re);
  return m ? m[1] : '';
}

function parseFeed(xml, feed) {
  const items = [];
  const blocks = String(xml).match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const block of blocks) {
    const title = stripTags(pick(/<title[^>]*>([\s\S]*?)<\/title>/i, block));
    let link = decodeEntities(pick(/<link[^>]*>([\s\S]*?)<\/link>/i, block)).trim();
    if (!link) link = decodeEntities(pick(/<link[^>]*href="([^"]+)"/i, block)).trim();
    if (!title || !/^https?:\/\//i.test(link)) continue;
    let date = parseDate(pick(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i, block));
    if (date) {
      const now = Date.now();
      if (date.getTime() > now + 5 * 60000) date = new Date(date.getTime() - 2 * 3600000);
      if (date.getTime() > now + 5 * 60000) date = null;
    }
    let image = '';
    if (feed.images) {
      image =
        decodeEntities(pick(/<image[^>]*>\s*<url>([\s\S]*?)<\/url>/i, block)).trim() ||
        decodeEntities(pick(/<media:content[^>]*url="([^"]+)"/i, block)).trim() ||
        decodeEntities(pick(/<enclosure[^>]*url="([^"]+)"/i, block)).trim();
      if (!/^https?:\/\//i.test(image)) image = '';
    }
    items.push({
      t: title,
      u: link,
      s: feed.source,
      sid: feed.id,
      d: date ? date.toISOString() : null,
      img: image
    });
  }
  return items;
}

async function loadFeed(feed) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
  try {
    const res = await fetch(feed.url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': UA,
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        'Accept-Language': 'ar,en;q=0.8'
      }
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseFeed(xml, feed);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function allItems() {
  const now = Date.now();
  if (cache.items.length && now - cache.at < TTL_MS) return cache.items;
  if (inflight) return inflight;
  inflight = (async () => {
    const parts = await Promise.all(FEEDS.map(loadFeed));
    lastCounts = Object.fromEntries(FEEDS.map((f, i) => [f.id, parts[i].length]));
    const byKey = new Map();
    for (const list of parts) {
      for (const it of list) {
        const key = normalize(it.t);
        const prev = byKey.get(key);
        if (!prev || String(it.d || '') > String(prev.d || '')) byKey.set(key, it);
      }
    }
    const merged = [...byKey.values()];
    merged.sort((a, b) => String(b.d || '').localeCompare(String(a.d || '')));
    if (merged.length) cache = { at: now, items: merged };
    return merged;
  })();
  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

// ------------------------------ الفلترة -----------------------------------
// بيقرأ أكتر من اسم بارامتر (k / q / teams) ويرجّع مفاتيح موحّدة بدون تكرار،
// عشان أي حد يجرّب الدالة بإيده بـ?q= يلاقي نفس النتيجة بدل صفر مربك.
function listOf(params, ...names) {
  const out = new Set();
  for (const name of names) {
    const raw = String(params.get(name) || '');
    for (const k of raw.split('|').map((x) => normalize(x))) {
      if (k.length >= 3) out.add(k);
    }
  }
  return [...out];
}

// الأولوية: خبر يخص أحد الفريقين قبل خبر يخص البطولة وحدها
function filterItems(items, teamKeys, compKeys) {
  const out = [];
  for (const it of items) {
    const t = normalize(it.t);
    const hitTeam = teamKeys.some((k) => t.includes(k));
    const hitComp = compKeys.some((k) => t.includes(k));
    if (!hitTeam && !hitComp) continue;
    out.push({ it, p: hitTeam ? 0 : 1 });
  }
  out.sort((a, b) => (a.p - b.p) || String(b.it.d || '').localeCompare(String(a.it.d || '')));
  return out.map((x) => x.it);
}

// Pages Function — نفس مسار /api/news
export async function onRequest(context) {
  const params = new URL(context.request.url).searchParams;
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1200'
  };
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers });
  try {
    const teamKeys = listOf(params, 'k', 'q', 'teams');
    const compKeys = listOf(params, 'c', 'comp');
    if (!teamKeys.length && !compKeys.length) {
      // سبب صريح بدل صفر صامت: مفيش مفاتيح أصلًا
      return json({ ok: true, count: 0, items: [], reason: 'no-keys', feeds: lastCounts });
    }
    const all = await allItems();
    const items = filterItems(all, teamKeys, compKeys).slice(0, MAX_ITEMS);
    // feeds دايمًا في الرد: الفرق بين «المصادر فاضية» و«مفيش خبر مطابق»
    const body = { ok: true, count: items.length, items, feeds: lastCounts };
    if (!items.length) body.reason = all.length ? 'no-match' : 'feeds-empty';
    return json(body);
  } catch {
    return json({ ok: false, count: 0, items: [], reason: 'error' });
  }
}
