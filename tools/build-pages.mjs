// ============================================================================
// بناء صفحات الموقع الثابتة من data/fixtures.json
// ----------------------------------------------------------------------------
// التشغيل بعد كل تحديث للبيانات:
//   node tools/fetch-data.mjs && node tools/build-pages.mjs
//
// كل الشكل (HTML + CSS + JS) بيتولّد من هنا ومن assets/، ومفيش أي صفحة
// بتتعدّل بالإيد. لو غيّرت التصميم، غيّره هنا وفي assets/style.css.
//
// يولّد: index.html، day/*.html، competition/*.html، match/*.html،
//        results.html، competitions.html، about/privacy/contact/404،
//        sitemap.xml، robots.txt
// ============================================================================

import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { computeStandings, renderStandings } from './standings.mjs';
import { computeScorers } from './scorers.mjs';
import { renderEvents, renderStats, renderLineups, renderRatings, renderSummary, renderSectionNav, arOrBlank } from './match-detail.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// بصمة ملفات الأصول: بتتحط في اسم كاش الـ Service Worker وفي رابط كل ملف،
// فأول زيارة بعد النشر بتجيب الملفات الجديدة من الشبكة بدل الكاش القديم.
const ASSET_FILES = ['assets/style.css', 'assets/ui.css', 'assets/app.js', 'assets/live.js', 'assets/pwa.css', 'assets/pwa.js'];
const ASSET_V = await (async () => {
  const h = createHash('sha256');
  for (const f of ASSET_FILES) {
    try { h.update(await readFile(path.join(ROOT, f))); } catch {}
  }
  return h.digest('hex').slice(0, 8);
})();
const data = JSON.parse(await readFile(path.join(ROOT, 'data/fixtures.json'), 'utf8'));

// إعدادات الموقع تُقرأ من data/competitions.json (الملف اليدوي) وتعلو على النسخة
// المولّدة داخل data/fixtures.json، عشان تغيير النطاق أو بيانات التواصل ما يستناش
// تحديث البيانات اليومي.
let siteFile = {};
try {
  siteFile = JSON.parse(await readFile(path.join(ROOT, 'data/competitions.json'), 'utf8')).site || {};
} catch {}
const site = Object.assign({}, data.site || {}, siteFile);

// أسماء الفرق بالإنجليزية قد تظهر داخل تفاصيل المباراة (مثل اسم الخصم في التشكيل السابق) — نستبدلها بالعربية
const officialArabic = JSON.parse(await readFile(path.join(ROOT, 'data/arabic-names.v1.json'), 'utf8'));
if (officialArabic.schema_version !== 1 || officialArabic.namespace !== 'livescore') throw new Error('Invalid Arabic name dictionary');
const TEAMS_AR = JSON.parse(await readFile(path.join(ROOT, 'data/teams-ar.json'), 'utf8')).teams || {};
for (const [id, name] of Object.entries(officialArabic.clubs)) {
  TEAMS_AR[id] = { ...TEAMS_AR[id], ar: name.ar };
}
const EN2AR = Object.values(TEAMS_AR)
  .filter((t) => t.en && t.ar && t.en.length >= 4)
  .sort((a, b) => b.en.length - a.en.length)
  .map((t) => [new RegExp(`\\b${t.en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), t.ar]);
function arTeamText(str) {
  let out = String(str);
  for (const [re, ar] of EN2AR) out = out.replace(re, ar);
  return out;
}

const BASE = String(site.base_url || 'https://example.com').replace(/\/+$/, '');
const TZ = site.timezone || 'Africa/Cairo';
const TZ_LABEL = site.timezone_label_ar || 'بتوقيت القاهرة';
const BRAND = site.brand_ar || 'الملعب';
const CREDIT = site.credit_ar || 'إنتاج The Reads';
const CONTACT = site.contact || {};
// المساحات الإعلانية: مش بتترسم خالص لحد ما يتحط إعلان حقيقي في site.ads.
// الأبعاد المحجوزة في assets/style.css جاهزة ليوم ما يتفعّل.
const ADS_ON = Boolean(site.ads && site.ads.enabled);

const comps = data.competitions;
const compBySlug = new Map(comps.map((c) => [c.slug, c]));
const compMarks = data.comp_marks || {};
// شعار البريميرليج من المزوّد مش الشعار الحقيقي (درع PL فوق صليب) — نستخدم النسخة الصح من أصول الموقع
compMarks['premier-league'] = Object.assign({}, compMarks['premier-league'], { badge: `${BASE}/assets/badges/premier-league.png` });
const matches = data.matches;

// تفاصيل المباريات (تشكيل/أحداث/إحصائيات) مكتوبة في data/match-details/{id}.json
// بواسطة fetch-data. لو ملف مباراة مش موجود، أقسامها بتختفي ببساطة.
const detailsDir = path.join(ROOT, 'data/match-details');
const detailById = new Map();
if (existsSync(detailsDir)) {
  for (const f of readdirSync(detailsDir)) {
    if (!f.endsWith('.json')) continue;
    try {
      const d = JSON.parse(await readFile(path.join(detailsDir, f), 'utf8'));
      detailById.set(String(d.id || f.replace(/\.json$/, '')), d);
    } catch {}
  }
}
// Wikipedia squad names only affect the club that clears the coverage gate.
const REFS_AR = JSON.parse(await readFile(path.join(ROOT, 'data/referees-ar.json'), 'utf8')).referees || {};
const refAr = (n) => (n && REFS_AR[n] && /[\p{Script=Arabic}]/u.test(REFS_AR[n].ar || '')) ? REFS_AR[n].ar : null;
const squadNames = JSON.parse(await readFile(path.join(ROOT, 'data/names-ar.json'), 'utf8')).clubs || {};
const squadKey = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const eligibleNames = Object.fromEntries(Object.entries(squadNames).filter(([, c]) =>
  c.players > 0 && c.mapped === Object.keys(c.names || {}).length && c.mapped * 5 >= c.players * 4));
function withSquadNames(detail, game) {
  if (!detail) return detail;
  const usedSources = new Set();
  const mapSide = (s) => {
    const team = s.side === 'home' ? game.home : s.side === 'away' ? game.away : null;
    const clubName = team?.name_en || team?.name;
    const map = Object.hasOwn(eligibleNames, clubName) ? eligibleNames[clubName].names : null;
    const checkedName = (p, entries) => p && Object.hasOwn(entries, String(p.id)) ? entries[String(p.id)].ar : null;
    const localize = (p) => {
      if (!p) return p;
      const preferred = checkedName(p, officialArabic.players);
      if (preferred) return {...p, name_ar: preferred};
      if (!map) return p;
      for (const name of [p.full_name, p.name]) {
        const key = squadKey(name);
        if (Object.hasOwn(map, key) && /[\p{Script=Arabic}]/u.test(map[key].ar || '')) {
          usedSources.add(eligibleNames[clubName].page);
          return {...p, name_ar: map[key].ar};
        }
      }
      return p;
    };
    const coach = checkedName(s.coach, officialArabic.coaches);
    return {...s, ...(coach ? {coach: {...s.coach, name_ar: coach}} : {}), ...Object.fromEntries(['starters', 'bench', 'unavailable'].filter(k => Array.isArray(s[k])).map(k => [k, s[k].map(localize)]))};
  };
  // نفس قاعدة التشكيل على الأحداث: قاموس اللاعبين بالمعرّف، وبعده خريطة أسماء الفريق
  // بمفتاح الاسم المطبَّع. الأحداث بترجع من المزود إنجليزي في locale=en و ar الاتنين،
  // فمفيش مصدر عربي غير اللي بنستخدمه في التشكيل.
  const mapSideIncident = (p, side) => {
    if (!p || typeof p !== 'object') return p;
    const team = side === 'home' ? game.home : side === 'away' ? game.away : null;
    const clubName = team?.name_en || team?.name;
    const entries = Object.hasOwn(eligibleNames, clubName) ? eligibleNames[clubName].names : null;
    const preferred = p && p.id && Object.hasOwn(officialArabic.players, String(p.id)) ? officialArabic.players[String(p.id)].ar : null;
    // لو المزود رجّع الاسم عربي في الحدث نفسه، استخدمه قبل خريطة الفريق.
    for (const raw of [p.full_name, p.name]) {
      const v = String(raw || '').trim();
      if (!v || !/[\p{Script=Arabic}]/u.test(v) || /[A-Za-z]/.test(v)) continue;
      const parts = v.split(/[،,]/).map(s => s.trim()).filter(Boolean);
      return {...p, name_ar: parts.length === 2 ? `${parts[1]} ${parts[0]}` : v};
    }
    if (preferred) return {...p, name_ar: preferred};
    if (!entries) return p;
    for (const name of [p.full_name, p.name]) {
      const key = squadKey(name);
      if (Object.hasOwn(entries, key) && /[\p{Script=Arabic}]/u.test(entries[key].ar || '')) {
        usedSources.add(eligibleNames[clubName].page);
        return {...p, name_ar: entries[key].ar};
      }
    }
    return p;
  };
  const localizeIncidents = (list) => Array.isArray(list) ? list.map((inc) => ({...inc,
    player: mapSideIncident(inc.player, inc.side),
    assist: mapSideIncident(inc.assist, inc.side)})) : list;
  const localized = { ...detail,
    lineups: Array.isArray(detail.lineups?.teams) ? { ...detail.lineups, teams: detail.lineups.teams.map(mapSide) } : detail.lineups,
    previous_lineups: Array.isArray(detail.previous_lineups?.sides) ? { ...detail.previous_lineups, sides: detail.previous_lineups.sides.map(mapSide) } : detail.previous_lineups,
    incidents: localizeIncidents(detail.incidents),
    info: detail.info ? {...detail.info, referee_ar: refAr(detail.info.referee)} : detail.info
  };
  return { ...localized, squadNameSources: [...usedSources].filter(Boolean) };
}
const shareDir = path.join(ROOT, 'assets/share');
const shareCard = (id) => (existsSync(path.join(shareDir, `${id}.png`)) ? `${BASE}/assets/share/${id}.png` : null);
// كارت مشاركة واحد للSite كله، لأي صفحة ملهاش كارت خاص.
const DEFAULT_OG = `${BASE}/assets/2-almalab-og-share-1200x630.png`;
// التوقعات مفتوحة تاني من 12 ديسمبر 2026: /api/predict بقى موجود ومربوط بمخزن
// KV (PREDICT)، والكارت بيرسم أرقام أصوات حقيقية. لو الدالة وقعت أو اتربطت
// غلط، assets/predict.js بيقول للمستخدم "التوقعات مش مفعّلة" بدل ما يبان مكسور.
const PREDICT_ON = true;
const byDate = new Map();
for (const m of matches) {
  if (!byDate.has(m.date)) byDate.set(m.date, []);
  byDate.get(m.date).push(m);
}
for (const list of byDate.values()) list.sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc));

const dateFmt = {
  full: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }),
  short: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ }),
  wd: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', timeZone: TZ }),
  day: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', timeZone: TZ }),
  // ص/م لازمين: "11:29" لوحدها تتفهم 11 بالليل، والساعة دي بتوقيت القاهرة.
  stamp: new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: TZ })
};

const asDate = (ymd) => new Date(`${ymd}T10:00:00Z`);
const fullDate = (ymd) => dateFmt.full.format(asDate(ymd));
const shortDate = (ymd) => dateFmt.short.format(asDate(ymd));
const weekdayOf = (ymd) => dateFmt.wd.format(asDate(ymd));
const dayNumOf = (ymd) => dateFmt.day.format(asDate(ymd));

const todayCairo = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const windowFrom = data.window.from;
const windowTo = data.window.to;
const homeDate = todayCairo >= windowFrom && todayCairo <= windowTo ? todayCairo : data.window.today;
const updatedLabel = dateFmt.stamp.format(new Date(data.generated_at));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const jsonldSafe = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

// ---------- بيانات منظّمة (JSON-LD) للصفحات اللي فيها قوائم مباريات ----------
const LD_WEBSITE = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: BRAND,
  url: `${BASE}/`,
  inLanguage: 'ar'
};

const ldList = (name, list) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name,
  numberOfItems: list.length,
  itemListElement: list.slice(0, 60).map((m, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: `${m.home.name} × ${m.away.name}`,
    url: `${BASE}/match/${m.id}.html`
  }))
});

const ldCrumbs = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.url }))
});

const hasPage = (m) => (compBySlug.get(m.comp)?.priority || 9) === 1;
const compName = (m) => compBySlug.get(m.comp)?.name_ar || m.comp;
const bcText = (m) => m.broadcaster_ar || 'غير معلن';

function stateLabel(m) {
  if (m.state === 'live') return m.minute ? `الدقيقة ${m.minute}` : 'مباشر';
  const labels = {
    upcoming: 'لم تبدأ',
    finished: 'انتهت',
    postponed: 'مؤجلة',
    cancelled: 'ملغاة',
    abandoned: 'توقفت',
    interrupted: 'متوقفة',
    unknown: 'غير محددة'
  };
  return labels[m.state] ?? '';
}

// عدد المباريات بصيغة عربية سليمة
function countMatches(n) {
  if (n === 1) return 'مباراة واحدة';
  if (n === 2) return 'مباراتان';
  if (n >= 3 && n <= 10) return `${n} مباريات`;
  return `${n} مباراة`;
}

function countComps(n) {
  if (n === 1) return 'بطولة واحدة';
  if (n === 2) return 'بطولتين';
  if (n >= 3 && n <= 10) return `${n} بطولات`;
  return `${n} بطولة`;
}

// ------------------------------- الأيقونات --------------------------------
const ICON = {
  tv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="7.5" width="19" height="13" rx="2.5"/><path d="M8 3.5l4 4 4-4"/></svg>',
  trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.5h8v5.5a4 4 0 0 1-8 0z"/><path d="M8 5.5H5v1.5a3 3 0 0 0 3 3"/><path d="M16 5.5h3v1.5a3 3 0 0 1-3 3"/><path d="M12 13v3.5"/><path d="M8.5 20h7l-.8-3.5h-5.4z"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.6 3.5h3.1l1.5 3.9-2 1.4a12.6 12.6 0 0 0 5.9 5.9l1.4-2 3.9 1.5v3.1a2 2 0 0 1-2.2 2A17.4 17.4 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.6a8.2 8.2 0 0 1-11.9 7.3L4 20.5l1.6-4.6A8.2 8.2 0 1 1 21 11.6z"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11.2v5"/><path d="M12 7.9h.01"/></svg>',
  ball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 8.2l3.4 2.4-1.3 4h-4.2l-1.3-4z"/><path d="M12 3.5v4.7M4.2 9.7l4.4 1.4M19.8 9.7l-4.4 1.4M7.9 20.2l2-5.6M16.1 20.2l-2-5.6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-11.6 7.2L4 20l1.4-4.3A8 8 0 1 1 20 11.5z"/><path d="M9 11.5h6M12 8.5v6"/></svg>'
};


// ------------------------------- الهيكل العام -------------------------------
function header(rel, activeNav) {
  const item = (href, label, key) =>
    `<a href="${rel}${href}"${activeNav === key ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<header class="hdr">
  <div class="wrap hdr-in">
    <a class="brand" href="${rel}index.html">
      <img class="brand-lockup" src="/assets/1-almalab-header-ar.png" alt="${esc(BRAND)}" width="600" height="203" style="display:block;width:clamp(76px,24vw,154px);max-width:100%;height:auto;background:#171a1d;border-radius:6px">
    </a>
    <nav class="nav" aria-label="التنقل الرئيسي">
      ${item('index.html', 'المباريات', 'home')}
      ${item('results.html', 'النتائج', 'results')}
      ${item('competitions.html', 'البطولات', 'competitions')}
    </nav>
  </div>
</header>`;
}

// ------------------------------- الإعلان -----------------------------------
// وحدة Adsterra 300x250 الخاصة بهذا الموقع (PID 32745775). المفتاح مربوط بالنطاق،
// فما ينفعش نستخدم مفتاح موقع تاني هنا. الحاوية ثابتة 300x250 فوق الفوتر عشان
// الصفحة ما تتحركش لما الإعلان يوصل، والسكربت inline لأن اللودر بيكتب الإطار
// وقت التحميل نفسه.
const AD_UNIT = { key: '99c6720825113d381a8da75f1d263248', width: 300, height: 250 };

function adSlot() {
  return `<aside class="ad-slot" aria-label="Advertisement">
  <span class="ad-slot-label">Advertisement</span>
  <div class="ad-slot-box">
<script>atOptions={'key':'${AD_UNIT.key}','format':'iframe','height':${AD_UNIT.height},'width':${AD_UNIT.width},'params':{}};</script>
<script data-cfasync="false" src="https://bauval.org/22/${AD_UNIT.key}"></script>
  </div>
</aside>`;
}

// Native Banner (PID 32746176) - جوه المحتوى بعد أول سكشن.
const NATIVE_UNIT = { id: '6dfc44421bd015306d8cd5a1c5152040' };
function nativeAdSlot() {
  return `<aside class="ad-native" aria-label="Advertisement">
  <span class="ad-slot-label">Advertisement</span>
<script async fetchpriority="high" data-cfasync="false" src="https://bauval.org/21/${NATIVE_UNIT.id}"></script>
<div id="container-${NATIVE_UNIT.id}"></div>
</aside>`;
}

// 320x50 (PID 32746186) - شريط رفيع فوق الفوتر، أقل من 480px بس.
const SLIM_UNIT = { key: 'f8ef6ea8bf7d4bf20330049d7c60a417', width: 320, height: 50 };
function slimAdSlot() {
  return `<aside class="ad-slim" aria-label="Advertisement">
  <span class="ad-slot-label">Advertisement</span>
  <div class="ad-slim-box">
<script>atOptions={'key':'${SLIM_UNIT.key}','format':'iframe','height':${SLIM_UNIT.height},'width':${SLIM_UNIT.width},'params':{}};</script>
<script data-cfasync="false" src="https://bauval.org/22/${SLIM_UNIT.key}"></script>
  </div>
</aside>`;
}

function footer(rel) {
  return `<footer class="ftr">
  <div class="wrap">
    <nav aria-label="روابط الموقع">
      <a href="${rel}scorers.html">الهدافون</a>
      <a href="${rel}about.html">عن الموقع</a>
      <a href="${rel}privacy.html">سياسة الخصوصية</a>
      <a href="${rel}contact.html">اتصل بنا</a>
    </nav>
    <p>كل المواعيد معروضة ${esc(TZ_LABEL)}. القناة الناقلة معلومة عامة عن البطولة وقد تتغير قبل المباراة.</p>
    <p>آخر تحديث للبيانات: ${esc(updatedLabel)} ${esc(TZ_LABEL)}</p>
    <p class="credit">${esc(CREDIT)}</p>
  </div>
</footer>`;
}

// Cloudflare Pages serves every page at the extensionless URL and answers the
// .html form with a 308. The sitemap and the canonical tag are built from the
// file names, so they used to advertise the redirecting form; both go through
// this so what we publish is the URL a visitor actually lands on.
function servedPath(p) {
  if (!p || p === '/') return '/';
  return p.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
}

function layout({ title, desc, urlPath, rel, nav, content, jsonld, noindex, og, builtDate = homeDate, scripts = ['live.js'], ads = 'all' }) {
  const canonical = BASE + servedPath(urlPath);
  // صفحة المباريات: الإعلان الوحيد في العمود الجانبي، فمفيش إعلان جوّه القائمة.
  const withNativeAd = nav === 'home' ? content : (content.includes('</section>') ? content.replace('</section>', `</section>\n${nativeAdSlot()}`, ) : content + nativeAdSlot());
  const image = (og && og.image) || DEFAULT_OG;
  return `<!doctype html>
<html lang="ar" dir="rtl" data-built-date="${builtDate}" data-page="${nav}">
<head>
<meta charset="utf-8">
<link rel="icon" href="/assets/3-favicon-B.ico" type="image/x-icon">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>
(function(){
  var built = document.documentElement.getAttribute('data-built-date');
  var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  if (!built || built === today) return;
  document.addEventListener('DOMContentLoaded', function(){
    var chips = document.querySelectorAll('.dchip[data-date]');
    var target = null, prev = null;
    for (var i = 0; i < chips.length; i++) {
      if (chips[i].getAttribute('data-date') === today) target = chips[i];
      if (chips[i].className.indexOf('is-today') >= 0) prev = chips[i];
    }
    if (prev && prev !== target) {
      prev.className = prev.className.replace(/\s*is-today/, '');
      prev.removeAttribute('aria-current');
      var pw = prev.querySelector('.w');
      if (pw && prev.getAttribute('data-wd')) pw.textContent = prev.getAttribute('data-wd');
    }
    if (target && target.className.indexOf('is-today') < 0) {
      target.className += ' is-today';
      target.setAttribute('aria-current', 'date');
      var tw = target.querySelector('.w');
      if (tw) tw.textContent = '\u0627\u0644\u064a\u0648\u0645';
    }
    var h1 = document.querySelector('h1');
    if (h1 && h1.textContent.indexOf('\u0645\u0628\u0627\u0631\u064a\u0627\u062a \u0627\u0644\u064a\u0648\u0645') === 0) {
      h1.textContent = h1.textContent.replace('\u0645\u0628\u0627\u0631\u064a\u0627\u062a \u0627\u0644\u064a\u0648\u0645', '\u0645\u0628\u0627\u0631\u064a\u0627\u062a');
    }
    if (document.title.indexOf('\u0645\u0628\u0627\u0631\u064a\u0627\u062a \u0627\u0644\u064a\u0648\u0645') === 0) {
      document.title = document.title.replace('\u0645\u0628\u0627\u0631\u064a\u0627\u062a \u0627\u0644\u064a\u0648\u0645', '\u0645\u0628\u0627\u0631\u064a\u0627\u062a');
    }
    var live = document.querySelector('[data-state="live"]');
    if (target) {
      var nav = document.getElementById('dates');
      var strip = nav ? nav.parentNode.parentNode : null;
      if (strip && strip.className.indexOf('dates') >= 0 && !document.getElementById('today-banner')) {
        var dt = new Date(today + 'T12:00:00Z');
        var wd = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', timeZone: 'Africa/Cairo' }).format(dt);
        var md = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(dt);
        var a = document.createElement('a');
        a.id = 'today-banner';
        a.className = 'today-banner';
        a.href = target.getAttribute('href');
        a.textContent = '\u0627\u0644\u0646\u0647\u0627\u0631\u062f\u0629 ' + wd + '\u060c ' + md + ' \u2014 \u0634\u0648\u0641 \u0645\u0628\u0627\u0631\u064a\u0627\u062a \u0627\u0644\u0646\u0647\u0627\u0631\u062f\u0629';
        strip.parentNode.insertBefore(a, strip);
      }
    }
    if (live) return;
    if (document.documentElement.getAttribute('data-page') === 'home' && target) {
      // الرئيسية ليها يوم واحد: النهاردة. لو النقل حصل مرة واحدة في الجلسة،
      // أي زيارة بعد كده بتعرض مباريات إمبارح تحت تاريخ النهاردة.
      location.replace(target.getAttribute('href'));
    }
  });
})();
</script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ''}<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0a0e0c" media="(prefers-color-scheme: dark)">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(BRAND)}">
<meta property="og:locale" content="ar_EG">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
${image ? `<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc((og && og.alt) || title)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${esc(image)}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
` : '<meta name="twitter:card" content="summary">\n'}
<link rel="preload" href="${rel}assets/fonts/plex-arabic-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${rel}assets/fonts/plex-arabic-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${rel}assets/fonts/plex-latin-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${rel}assets/style.css?v=${ASSET_V}">
<link rel="stylesheet" href="${rel}assets/ui.css?v=${ASSET_V}">
${jsonld ? (Array.isArray(jsonld) ? jsonld : [jsonld]).map((o) => `<script type="application/ld+json">${jsonldSafe(o)}</script>`).join('\n') + '\n' : ''}</head>
<body>
<a class="skip" href="#main">تخطي إلى المحتوى</a>
${header(rel, nav)}
<main id="main">
${withNativeAd}
</main>
${nav === 'home' || ads === 'native' ? '' : adSlot()}
${nav === 'home' || ads === 'native' || ads === 'single' ? '' : slimAdSlot()}
${footer(rel)}
<script src="${rel}assets/app.js?v=${ASSET_V}" defer></script>
${scripts.map((s) => `<script src="${rel}assets/${s}?v=${ASSET_V}" defer></script>`).join('\n')}
</body>
</html>
`;
}

// --------------------------- شعار البطولة والشعارات ------------------------
function markChip(slug, cls = '') {
  const mark = compMarks[slug];
  const badge = mark && mark.badge ? mark.badge : null;
  if (badge) {
    return `<span class="mark-chip${cls ? ` ${cls}` : ''}"><img src="${esc(badge)}" alt="" width="20" height="20" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>`;
  }
  return `<span class="mark-chip${cls ? ` ${cls}` : ''}">${ICON.trophy}</span>`;
}

function initialsOf(team) {
  if (team && team.abbr) return String(team.abbr).slice(0, 3).toUpperCase();
  const name = String((team && team.name) || '').trim();
  if (!name) return '؟';
  const first = name.split(/\s+/)[0].replace(/^ال/, '');
  return first.slice(0, 2);
}

// الشعار: الصورة فوق بلوك محايد فيه الحروف الأولى، فلو فشل تحميل الصورة
// (أو ما كانش للفريق شعار في المصدر) بيظهر البلوك بالحروف من غير أي كسر في التصميم.
function crest(team, size = 24) {
  const lg = size > 30 ? ' lg' : '';
  const initials = esc(initialsOf(team));
  const img = team && team.crest
    ? `<img src="${esc(team.crest)}" alt="${esc((team && team.name) || '')}" width="${size}" height="${size}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : '';
  return `<span class="crest${lg}${img ? ' has-img' : ''}" data-i="${initials}">${img}</span>`;
}

// ------------------------------- شريط الأيام -------------------------------
function addDay(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function dateStrip(current, rel) {
  const chips = [];
  // سبعة أيام حول اليوم المعروض بدل الشريط الطويل: اليوم في النص وثلاثة على كل جانب.
  const anchor = current >= windowFrom && current <= windowTo ? current : homeDate;
  const shift = (ymd, n) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  let first = anchor;
  for (let i = 0; i < 3; i++) first = shift(first, -1);
  if (first < windowFrom) first = windowFrom;
  let last = first;
  for (let i = 0; i < 6; i++) last = shift(last, 1);
  if (last > windowTo) { last = windowTo; first = shift(last, -6); if (first < windowFrom) first = windowFrom; }
  for (let d = first; d <= last; d = addDay(d)) {
    const isCurrent = d === current;
    const isToday = d === todayCairo;
    const href = d === homeDate ? `${rel}index.html` : `${rel}day/${d}.html`;
    chips.push(
      `<a class="dchip${isToday ? ' is-today' : ''}" href="${href}"${isCurrent ? ' aria-current="date"' : ''} aria-label="${esc(fullDate(d))}" data-date="${d}" data-wd="${esc(weekdayOf(d))}">` +
      `<span class="w">${isToday ? 'اليوم' : esc(weekdayOf(d))}</span><span class="n">${esc(dayNumOf(d))}</span></a>`
    );
  }
  return `<div class="dates">
  <div class="wrap">
    <nav class="dates-in" id="dates" aria-label="اختيار اليوم">${chips.join('')}<a class="dates-more" href="${rel}results.html">التقويم</a></nav>
  </div>
</div>`;
}

// -------------------------------- صف المباراة ------------------------------
function broadcasterInline(m) {
  const known = Boolean(m.broadcaster_ar);
  return `<span class="bci${known ? '' : ' is-unknown'}">${ICON.tv}${esc(bcText(m))}</span>`;
}

// نتيجة بالشكل الصح في RTL: رقم البيت الأول فيقع على اليمين جانب اسمه،
// والضيف بعده على الشمال. مينفعش نحط "2 - 3" جوه bdi واحدة، لأن الأرقام
// والشرطة بينهم بتتحول لكتلة واحدة LTR والنتيجة تبان مقلوبة.
function scoreHtml(h, a, attrs = '', cls = 'sc') {
  return `<span class="${cls}"${attrs}><span>${Number(h)}</span><span class="sd">-</span><span>${Number(a)}</span></span>`;
}

// سطر النتيجة اللي بيتحدث لحظيًا في فقرة "عن المباراة"
function liveScoreLine(m) {
  if (!m.score) return 'النتيجة تُحدَّث الآن.';
  return `النتيجة الحالية ${m.score.home} مقابل ${m.score.away}${m.minute ? ` (الدقيقة ${m.minute})` : ''}.`;
}

// مباراة جارية وقت البناء: مبنكتبش رقم قديم خالص، بنحط شرطة مكان الرقم
// لحد أول رد من الـ API. عرض الخانة ثابت فالصف مش بيتحرك لما الرقم ينزل.
function scorePlaceholder(attrs = '', cls = 'sc') {
  return `<span class="${cls}"${attrs}><span class="ph">–</span><span class="sd">-</span><span class="ph">–</span></span>`;
}

function matchRow(m, rel, opts = {}) {
  const live = m.state === 'live';
  const done = m.state === 'finished';
  const hasScore = m.score && (live || done);

  // الجارية وقت البناء مبتعرضش رقم قديم: شرطة لحد أول تحديث حقيقي
  const mid = live
    ? (hasScore ? scorePlaceholder(' data-live-score') : `<span class="ko" data-live-ko><bdi>${esc(m.time_cairo)}</bdi></span>`)
    : hasScore
      ? scoreHtml(m.score.home, m.score.away, ' data-live-score')
      : `<span class="ko" data-live-ko><bdi>${esc(m.time_cairo)}</bdi></span>`;

  const sub = live
    ? `<span class="live-pill" data-live-min>مباشر</span>`
    : `<span class="st" data-live-state>${esc(stateLabel(m))}</span>`;

  const meta = [];
  if (opts.showComp) meta.push(`<span class="cmpn">${esc(compName(m))}</span>`);
  if (opts.showDate) meta.push(`<span>${esc(shortDate(m.date))}</span>`);
  if (m.round) meta.push(`<span>الجولة ${esc(m.round)}</span>`);
  if (m.pen) meta.push(`<span>ترجيح ${scoreHtml(m.pen.home, m.pen.away)}</span>`);
  if (opts.showBc !== false) meta.push(broadcasterInline(m));

  const metaHtml = meta.length
    ? `<span class="m-meta">${meta.join('<span class="dot"></span>')}</span>`
    : '';

  // عمود الحالة (الوقت أو مباشر والدقيقة)، سطران للفريقين، عمود النتيجة.
  const statusCol = live ? sub : (hasScore ? sub : `${mid}${sub}`);
  const scoreCol = hasScore ? mid : (live ? mid : '');
  const teamAnchor = (t, extra = '') => (t && t.id
    ? `<a class="m-tm${extra}" href="${rel}team/${esc(String(t.id))}.html">${crest(t)}<span class="tn">${esc(t.name)}</span></a>`
    : `${crest(t)}<span class="tn">${esc(t.name)}</span>`);
  const ctxHtml = opts.ctx ? `<span class="m-ctx">${opts.ctx}</span>` : '';
  const inner = `<span class="m-st">${statusCol}</span><span class="m-teams">
      <span class="side">${teamAnchor(m.home)}</span>
      <span class="side away">${teamAnchor(m.away, ' away')}</span>
    </span><span class="m-sc">${scoreCol}</span>${metaHtml}${ctxHtml}`;

  const cls = `m${live ? ' is-live' : ''}${done ? ' is-done' : ''}${opts.ctx ? ' has-ctx' : ''}`;
  // data-mid / data-state عشان التحديث اللحظي يلاقي الصفوف الجارية على أي صفحة
  const attrs = `class="${cls}" data-mid="${esc(String(m.id))}" data-state="${esc(m.state)}"`;
  // رابط المباراة بيتغطي الكارت كله، ورابط كل فريق فوقه: الكارت بيوديك للمباراة
  // والاسم بيوديك لصفحة الفريق من غير روابط متداخلة.
  if (hasPage(m)) {
    return `<li ${attrs}><a class="m-link" href="${rel}match/${m.id}.html" aria-label="تفاصيل المباراة"></a><div class="m-in">${inner}</div></li>`;
  }
  return `<li ${attrs}><div class="m-in">${inner}</div></li>`;
}

function groupsFor(list, rel) {
  const byComp = new Map();
  for (const m of list) {
    if (!byComp.has(m.comp)) byComp.set(m.comp, []);
    byComp.get(m.comp).push(m);
  }
  const ordered = [...byComp.entries()].sort((a, b) => {
    const pa = compBySlug.get(a[0])?.rank ?? compBySlug.get(a[0])?.priority ?? 99;
    const pb = compBySlug.get(b[0])?.rank ?? compBySlug.get(b[0])?.priority ?? 99;
    if (pa !== pb) return pa - pb;
    return a[1][0].kickoff_utc.localeCompare(b[1][0].kickoff_utc);
  });
  return ordered.map(([slug, ms]) => {
    const c = compBySlug.get(slug);
    const known = Boolean(c.broadcaster_ar);
    return `<section class="comp">
  <div class="comp-h">
    <a class="comp-id" href="${rel}competition/${slug}.html">
      ${markChip(slug)}
      <span class="comp-t"><span class="comp-n">${esc(c.name_ar)}</span><span class="comp-c">${esc(c.country_ar)} · ${countMatches(ms.length)}</span></span>
    </a>
    <span class="bc-chip${known ? '' : ' is-unknown'}">${ICON.tv}${esc(c.broadcaster_ar || 'غير معلن')}</span>
    <a class="st-link" href="${rel}competition/${slug}.html">الترتيب</a>
  </div>
  <ul class="matches">
${ms.map((m) => matchRow(m, rel, { showBc: false })).join('\n')}
  </ul>
</section>`;
  });
}

// تجميع حسب اليوم (لصفحات البطولات التي تمتد لأكثر من يوم)
function dateGroups(list, rel) {
  const byD = new Map();
  for (const m of list) {
    if (!byD.has(m.date)) byD.set(m.date, []);
    byD.get(m.date).push(m);
  }
  return [...byD.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([d, ms]) =>
    `<h3 class="dayh"><a href="${d === homeDate ? `${rel}index.html` : `${rel}day/${d}.html`}">${esc(fullDate(d))}</a></h3>
<ul class="matches comp">
${ms.map((m) => matchRow(m, rel, { showBc: false })).join('\n')}
</ul>`);
}

const adTop = ADS_ON ? `<!-- مساحة إعلانية (ad-top): 728×90 على الديسكتوب، 320×100 على الموبايل. ألصق كود الإعلان داخل هذا العنصر فقط. لا تحمّل أي سكربت خارجي في الموقع قبل تحديث سياسة الخصوصية. -->
<div id="ad-top" class="ad-slot" aria-hidden="true"></div>` : '';
const adIn = ADS_ON ? `<!-- مساحة إعلانية (ad-in): 300×250 داخل المحتوى. ألصق كود الإعلان داخل هذا العنصر فقط. -->
<div id="ad-in" class="ad-slot" aria-hidden="true"></div>` : '';
const adBottom = ADS_ON ? `<!-- مساحة إعلانية (ad-bottom): 300×250 أسفل الصفحة. ألصق كود الإعلان داخل هذا العنصر فقط. -->
<div id="ad-bottom" class="ad-slot" aria-hidden="true"></div>` : '';


// شريط الدوريات حسب المنطقة (الرئيسية فقط) — عشان الزائر يلاقي دوريه بنظرة واحدة

// شريط أخبار من /api/news — بيتحمّل من المتصفح، ولو مفيش نتيجة بيفضل مخفي
function newsKeys(names) {
  const stop = new Set(['الدوري', 'الممتاز', 'دوري', 'نجوم', 'كاس', 'كأس', 'السوبر', 'الرياضي', 'نادي', 'فريق', 'ابطال', 'أبطال']);
  const out = new Set();
  for (const n of (names || []).filter(Boolean)) {
    out.add(n);
    const noAl = n.replace(/^ال/, '');
    if (noAl !== n && noAl.length >= 4) out.add(noAl);
    for (const w of n.split(/\s+/)) if (w.length >= 5 && !stop.has(w)) out.add(w);
  }
  return [...out].slice(0, 14);
}

function newsBlock(rel, teams, comps) {
  const k = newsKeys(teams).join('|');
  // أسماء البطولات تُستخدم كاملة فقط — تفكيكها لكلمات يجيب أخبار فرق تانية
  const c = [...new Set((comps || []).filter(Boolean))].slice(0, 6).join('|');
  if (!k && !c) return '';
  return `<div class="wrap">
<section class="news-wrap" data-news data-api="${rel}api/news" data-k="${esc(k)}" data-c="${esc(c)}" aria-labelledby="news-h" hidden>
  <h2 class="news-h" id="news-h">أخبار</h2>
  <ul class="news-list" data-news-list></ul>
  <p class="news-note">العناوين ملك أصحابها، والضغط على أي عنوان يفتح المقال الأصلي عند الناشر.</p>
</section>
</div>`;
}

function regionStrip(rel) {
  const GROUPS = [
    ['مصر وشمال أفريقيا', ['egyptian-premier-league', 'botola-pro', 'tunisia-ligue-1', 'algeria-ligue-1', 'caf-champions-league', 'caf-confederation-cup']],
    ['الخليج والعراق والشام', ['saudi-pro-league', 'uae-pro-league', 'qatar-stars-league', 'kuwait-premier-league', 'iraq-stars-league', 'jordan-pro-league', 'afc-champions-league-elite']],
    ['أوروبا', ['champions-league', 'premier-league', 'laliga', 'serie-a', 'bundesliga', 'ligue-1', 'eredivisie', 'primeira-liga', 'super-lig', 'europa-league', 'conference-league']]
  ];
  const byslug = new Map(comps.map((c) => [c.slug, c]));
  const cols = GROUPS.map(([title, slugs]) => {
    const items = slugs.map((sl) => byslug.get(sl)).filter(Boolean);
    if (!items.length) return '';
    return `<div class="region-col">
<h2 class="region-h">${esc(title)}</h2>
<div class="region-chips">${items.map((c) => `<a class="rchip" href="${rel}competition/${c.slug}.html">${esc(c.short_ar || c.name_ar)}</a>`).join('')}</div>
</div>`;
  }).filter(Boolean).join('\n');
  return `<div class="wrap"><section class="region-strip" aria-label="الدوريات حسب المنطقة">${cols}</section></div>`;
}

// جداول البطولات: تُحسب من كل المباريات المنتهية في الموسم (data/history.json)
// مش من صفحات الموقع. لو التغطية ناقصة الجدول مايتعرضش خالص.
const historyMatches = JSON.parse(await readFile(path.join(ROOT, 'data/history.json'), 'utf8')).matches || [];

// أحداث كل مباراة منتهية (أهداف وبطاقات) — الأساس اللي بيتحسب منه جدول الهدافين.
const incidentsById = new Map();
{
  const dir = path.join(ROOT, 'data', 'incidents');
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try { incidentsById.set(f.replace(/\.json$/, ''), JSON.parse(await readFile(path.join(dir, f), 'utf8'))); } catch {}
    }
  }
}
const PLAYERS_AR = JSON.parse(await readFile(path.join(ROOT, 'data/players-ar.json'), 'utf8')).players || {};
const scorersByComp = computeScorers(historyMatches, incidentsById, { teamsAr: TEAMS_AR, playersAr: PLAYERS_AR });
const standingsCache = new Map();
// بطولات بدور مجموعات: جدول واحد مجمّع لكل الفرق هيكون مضلل، فمنعرضش جدولها
const TABLE_SKIP = new Set(['caf-champions-league', 'caf-confederation-cup']);
const standingsFor = (slug) => {
  if (TABLE_SKIP.has(slug)) return { ok: false, reason: 'group-stage', rows: [], maxPlayed: 0, minPlayed: 0 };
  if (!standingsCache.has(slug)) standingsCache.set(slug, computeStandings(historyMatches, slug));
  return standingsCache.get(slug);
};


// خريطة شعارات الفرق: بتتجمع من كل المباريات، لأن ملف أسماء الفرق فيه الأسماء بس.
const TEAM_CREST = new Map();
for (const m of matches) {
  for (const t of [m.home, m.away]) {
    if (t && t.id != null && t.crest && !TEAM_CREST.has(String(t.id))) TEAM_CREST.set(String(t.id), t.crest);
  }
}
// شعار 18px جوه صف الجدول. لو الفريق مالوش شعار، بنسيب فراغ بنفس العرض عشان الأسماء تفضل متساوية.
const crest18 = (id) => {
  const url = TEAM_CREST.get(String(id));
  return url
    ? `<span class="stb-crest"><img src="${esc(url)}" alt="" width="18" height="18" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>`
    : '<span class="stb-crest" aria-hidden="true"></span>';
};

// جدول واحد في صفحة اليوم: البطولة الأهم (أقل rank) اللي عندها جدول مكتمل.
// مفيش جدول مكرر لكل بطولة زي الأول.
function dayStandings(list, rel) {
  const slugs = [...new Set(list.map((m) => m.comp))]
    .filter((s) => compBySlug.has(s))
    .sort((a, b) => (compBySlug.get(a).rank ?? 99) - (compBySlug.get(b).rank ?? 99));
  for (const slug of slugs) {
    const raw = standingsFor(slug);
    if (!raw.ok || raw.rows.length < 4) continue;
    const c = compBySlug.get(slug);
    const st = { ...raw, rows: raw.rows.map((r) => ({ ...r, name: (TEAMS_AR[r.id] && TEAMS_AR[r.id].ar) || r.name })) };
    return `<section class="stb-sec">
  <div class="sec-h">
    <h2>جدول ${esc(c.short_ar || c.name_ar)}</h2>
    <a class="sec-more" href="${rel}competition/${slug}.html">الجدول كامل</a>
  </div>
  ${renderStandings(st, esc, { limit: 8, crestOf: crest18, note: true, hrefOf: (id) => `${rel}team/${id}.html` })}
</section>`;
  }
  return '';
}

function dayContent(date, rel, { heading, intro }) {
  const list = byDate.get(date) || [];
  const groups = groupsFor(list, rel);
  const body = groups.length
    ? groups.join('\n')
    : `<p class="empty">لا توجد مباريات في البطولات التي نتابعها في هذا اليوم. <a href="${rel}results.html">شاهد نتائج الأيام الماضية</a>.</p>`;
  // عمود جانبي: إعلان واحد للصفحة، ومباريات الغد. بيثبت تحت الهيدر على الشاشات الكبيرة.
  const nextDate = addDay(date);
  const nextList = (byDate.get(nextDate) || []).slice(0, 5);
  const nextHref = nextDate === homeDate ? `${rel}index.html` : `${rel}day/${nextDate}.html`;
  const railNext = nextList.length
    ? `<section class="rail-block">
  <h2 class="rail-h">مباريات الغد</h2>
  <ul class="matches rail-list">${nextList.map((m) => matchRow(m, rel, { showBc: false, showDate: false })).join('\n')}</ul>
  <a class="rail-more" href="${nextHref}">كل مباريات الغد</a>
</section>`
    : '';
  const stands = dayStandings(list, rel);
  const railScorers = `<section class="rail-block">
  <h2 class="rail-h">الهدافون</h2>
  <p><a class="rail-more" href="${rel}scorers.html">ترتيب هدافي البطولات</a></p>
</section>`;
  const rail = `<aside class="rail" aria-label="جانب الصفحة">
${railScorers}
${adSlot()}
${railNext}
</aside>`;
  // صفحة اليوم بتقول للقارئ فين مواعيد الصلاة بتوقيت مدينته، مرة واحدة، جنب
  // عمود المواعيد مش في الفوتر: اللينك يظهر وقت الحاجة له. الرئيسية مستثناة
  // عشان اللينك مايتكررش على نفس المحتوى.
  const prayerLine = rel
    ? `<p class="sub">ولو محتاج تعرف مواعيد الصلاة في نفس اليوم، <a href="https://mawaqit-al-salah.pages.dev/">مواقيت الصلاة</a> بتوقيت مدينتك.</p>`
    : '';
  return `<div class="wrap">
<h1>${esc(heading)}</h1>
<p class="sub">${esc(intro)}</p>${prayerLine}
<div class="day-grid"><div class="day-main">${body}${stands}</div>${rail}</div>
</div>`;
}

// --------------------------------- الصفحات --------------------------------
// ---------------------------------------------------------------------------
// صفحات الفرق: كل فريق ظهر في المباريات له صفحة واحدة فيها شعاره، مباراته
// القادمة وقناتها، آخر خمس نتائج، ومركزه في جدول بطولته.
// ---------------------------------------------------------------------------
const FORM_AR = { w: 'ف', d: 'ت', l: 'خ' };
const teamIndex = new Map();
const teamFixture = (m, side) => m[side];
for (const m of matches) {
  for (const side of ['home', 'away']) {
    const t = teamFixture(m, side);
    if (!t || !t.id) continue;
    const id = String(t.id);
    if (!teamIndex.has(id)) {
      teamIndex.set(id, {
        id,
        name: (TEAMS_AR[id] && TEAMS_AR[id].ar) || t.name || '',
        crest: t.crest || '',
        comps: new Map(),
        next: [],
        last: []
      });
    }
    const entry = teamIndex.get(id);
    if (!entry.crest && t.crest) entry.crest = t.crest;
    entry.comps.set(m.comp, (entry.comps.get(m.comp) || 0) + 1);
  }
}
// البطولة الأساسية للفريق: الأكثر ظهورًا في مبارياته، ولو تعادلت الأقل rank
const teamComp = (entry) => {
  const list = [...entry.comps.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return (compBySlug.get(a[0])?.rank ?? 99) - (compBySlug.get(b[0])?.rank ?? 99);
  });
  return list.length ? compBySlug.get(list[0][0]) : null;
};

// مباريات كل فريق: القادمة من الـ fixtures، والمنتهية من تاريخ الموسم
const teamNext = new Map();
const teamLast = new Map();
for (const m of matches) {
  if (m.state !== 'upcoming' && m.state !== 'live') continue;
  for (const side of ['home', 'away']) {
    const t = m[side];
    if (!t || !t.id) continue;
    if (!teamNext.has(String(t.id))) teamNext.set(String(t.id), []);
    teamNext.get(String(t.id)).push(m);
  }
}
for (const m of historyMatches) {
  for (const side of ['home', 'away']) {
    const t = m[side];
    if (!t || !t.id) continue;
    if (!teamLast.has(String(t.id))) teamLast.set(String(t.id), []);
    teamLast.get(String(t.id)).push(m);
  }
}
for (const [id, list] of teamNext) list.sort((a, b) => String(a.kickoff_utc).localeCompare(String(b.kickoff_utc)));
for (const [id, list] of teamLast) list.sort((a, b) => String(b.date).localeCompare(String(a.date)));

// العدّاد بيتحسب في المتصفح من kickoff_cairo، والقيمة اللي في HTML هي حساب وقت
// البناء عشان اللي من غير جافاسكريبت يشوف حاجة معقولة.
function cdLabel(m) {
  const t = Date.parse(m.kickoff_cairo || '');
  if (!t) return '';
  const mins = Math.round((t - Date.now()) / 60000);
  if (mins <= 0) return 'بدأت';
  if (mins < 60) return `بعد ${mins} دقيقة`;
  const h = Math.floor(mins / 60), mm = mins % 60;
  if (h < 24) return `بعد ${h} ساعة${mm ? ` و${mm} دقيقة` : ''}`;
  const d = Math.floor(h / 24), hh = h % 24;
  return `بعد ${d} يوم${hh ? ` و${hh} ساعة` : ''}`;
}
const CD_SCRIPT = `<script>(function(){var e=document.querySelector(".nm-cd[data-ko]");if(!e)return;var t=Date.parse(e.getAttribute("data-ko"));if(!t)return;function f(){var d=t-Date.now(),s;if(d<=0){s="بدأت";}else{var m=Math.round(d/60000);if(m<60){s="بعد "+m+" دقيقة";}else{var h=Math.floor(m/60),mm=m%60;s="بعد "+h+" ساعة"+(mm?" و"+mm+" دقيقة":"");if(h>=24){var dd=Math.floor(h/24),hh=h%24;s="بعد "+dd+" يوم"+(hh?" و"+hh+" ساعة":"");}}}e.textContent=s;}f();setInterval(f,60000);})();</script>`;

function teamPage(entry) {
  const comp = teamComp(entry);
  const rel = '../';
  const table = comp ? standingsFor(comp.slug) : { ok: false, rows: [] };
  const row = table.ok ? table.rows.find((r) => String(r.id) === entry.id) : null;
  const next = (teamNext.get(entry.id) || [])[0];
  const last5 = (teamLast.get(entry.id) || []).slice(0, 5);
  const coming = (teamNext.get(entry.id) || []).slice(0, 4);

  const posLine = row
    ? `المركز ${row.pos} · ${row.pts} نقطة في ${row.p} ${row.p >= 3 && row.p <= 10 ? 'مباريات' : 'مباراة'}`
    : (comp ? 'الجدول مش كامل لسه' : '');
  const formChips = last5.length
    ? `<span class="hero-form" aria-label="آخر 5 نتائج">${last5.map((m) => {
        const isHome = String(m.home.id) === entry.id;
        const us = isHome ? m.score.home : m.score.away;
        const them = isHome ? m.score.away : m.score.home;
        const res = us > them ? 'w' : us < them ? 'l' : 'd';
        return `<span class="fch fch-${res}">${FORM_AR[res]}</span>`;
      }).join('')}</span>`
    : '';
  const nextLine = next
    ? `<span class="hero-next">التالي: ${esc(next.home.id === entry.id ? next.away.name : next.home.name)} · ${esc(shortDate(next.date))} · ${esc(next.time_cairo)}</span>`
    : '';
  const heroSide = formChips || nextLine
    ? `<div class="team-hero-side">${formChips}${nextLine}</div>`
    : '';
  const hero = `<div class="panel team-hero">
  <span class="team-crest">${entry.crest ? `<img src="${esc(entry.crest)}" alt="" width="56" height="56" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>
  <div class="team-hero-t">
    <h1>${esc(entry.name)}</h1>
    <p class="sub">${comp ? `<a href="${rel}competition/${comp.slug}.html">${esc(comp.name_ar)}</a>` : 'بطولات مختلفة'}${posLine ? ` · ${esc(posLine)}` : ''}</p>
  </div>
  ${heroSide}
</div>`;

  const nextMeta = next
    ? [
        comp ? `<a href="${rel}competition/${comp.slug}.html">${esc(comp.name_ar)}</a>` : '',
        next.round ? `الجولة ${esc(next.round)}` : '',
        next.kickoff_cairo ? `<span class="nm-cd" data-ko="${esc(next.kickoff_cairo)}">${esc(cdLabel(next))}</span>` : '',
        `<a class="nm-link" href="${rel}match/${next.id}.html">صفحة المباراة</a>`
      ].filter(Boolean).join('<span class="dot"></span>')
    : '';
  const nextBlock = next
    ? `<section class="sec">
  <div class="sec-h"><h2>المباراة القادمة</h2></div>
  <ul class="matches">${matchRow(next, rel, { showDate: false, showBc: false, ctx: esc(comp && comp.broadcaster_ar ? `الناقل في مصر: ${comp.broadcaster_ar}` : 'القناة الناقلة تُعلن قبل المباراة') })}</ul>
  <p class="nm-meta">${nextMeta}</p>
  ${CD_SCRIPT}
</section>`
    : `<section class="sec"><div class="sec-h"><h2>المباراة القادمة</h2></div><p class="empty">مفيش مباراة قادمة معروفة للفريق في الفترة المعروضة.</p></section>`;

  const lastBlock = last5.length
    ? `<section class="sec">
  <div class="sec-h"><h2>آخر 5 مباريات</h2></div>
  <ul class="team-results">
${last5.map((m) => {
  const isHome = String(m.home.id) === entry.id;
  const us = isHome ? m.score.home : m.score.away;
  const them = isHome ? m.score.away : m.score.home;
  const opp = isHome ? m.away : m.home;
  const res = us > them ? 'w' : us < them ? 'l' : 'd';
  const oppName = (TEAMS_AR[String(opp.id)] && TEAMS_AR[String(opp.id)].ar) || opp.name;
  return `    <li class="tr-item"><span class="fch fch-${res}">${FORM_AR[res]}</span><span class="tr-score">${us} - ${them}</span><span class="tr-opp">${esc(oppName)}</span><span class="tr-date">${esc(shortDate(m.date))}</span><span class="tr-venue">${isHome ? 'على أرضه' : 'خارج أرضه'}</span></li>`;
}).join('\n')}
  </ul>
</section>`
    : '';

  const comingBlock = coming.length > 1
    ? `<section class="sec">
  <div class="sec-h"><h2>مباريات قادمة</h2></div>
  <ul class="matches">${coming.slice(1).map((m) => matchRow(m, rel, { showDate: true, showBc: false })).join('\n')}</ul>
</section>`
    : '';

  const tableBlock = table.ok && row
    ? `<section class="stb-sec">
  <div class="sec-h"><h2>الترتيب</h2><a class="sec-more" href="${rel}competition/${comp.slug}.html">الجدول كامل</a></div>
  ${renderStandings({ ...table, rows: table.rows.filter((r) => Math.abs(r.pos - row.pos) <= 2).map((r) => ({ ...r, name: (TEAMS_AR[String(r.id)] && TEAMS_AR[String(r.id)].ar) || r.name })) }, esc, { crestOf: crest18, note: false })}
</section>`
    : '';

  const html = layout({
    title: `${entry.name}${comp ? ` - ${comp.name_ar}` : ''}: المباراة القادمة والترتيب | ${BRAND}`,
    desc: `${entry.name}: ${posLine || 'الترتيب والمباريات'}. موعد المباراة القادمة والقناة الناقلة بتوقيت القاهرة.`,
    urlPath: `/team/${entry.id}.html`,
    rel,
    nav: 'competitions',
    ads: 'native',
    content: `<div class="wrap">
<p class="crumbs"><a href="${rel}index.html">الرئيسية</a> / ${comp ? `<a href="${rel}competition/${comp.slug}.html">${esc(comp.name_ar)}</a> / ` : ''}${esc(entry.name)}</p>
${hero}
${nextBlock}
${lastBlock}
${comingBlock}
${tableBlock}
</div>`
  });
  return html;
}

const pages = [];

// 1) الرئيسية = مباريات اليوم
{
  const date = homeDate;
  const heading = date === todayCairo
    ? `مباريات اليوم: ${fullDate(date)}`
    : `مباريات ${fullDate(date)}`;
  const title = date === todayCairo
    ? `مباريات اليوم ${shortDate(date)} والقنوات الناقلة | ${BRAND}`
    : `مباريات ${shortDate(date)} والقنوات الناقلة | ${BRAND}`;
  const desc = `مواعيد مباريات ${shortDate(date)} بتوقيت القاهرة مجمّعة حسب البطولة، مع القناة الناقلة لكل مباراة: الدوري المصري الممتاز ودوري أبطال أوروبا والدوريات الأوروبية الكبرى.`;
  const list = byDate.get(date) || [];
  const compCount = new Set(list.map((m) => m.comp)).size;
  const intro = `${countMatches(list.length)} في ${countComps(compCount)} · كل المواعيد ${TZ_LABEL}.`;
  const html = layout({
    title,
    desc,
    urlPath: '/',
    rel: '',
    nav: 'home',
    // البطولات تحت قائمة المباريات: المباريات هي أول حاجة في الصفحة
    content: dateStrip(date, '') + dayContent(date, '', { heading, intro }) + regionStrip(''),
    jsonld: [LD_WEBSITE, ldList(heading, list)]
  });
  await writeFile(path.join(ROOT, 'index.html'), html);
  pages.push({ file: 'index.html', urlPath: '/', priority: '1.0' });
}

// 2) صفحات الأيام
await rm(path.join(ROOT, 'day'), { recursive: true, force: true });
await mkdir(path.join(ROOT, 'day'), { recursive: true });
for (const date of [...byDate.keys()].sort()) {
  if (date === homeDate) continue; // الرئيسية تغطي هذا اليوم
  const title = `مباريات ${shortDate(date)} والقنوات الناقلة | ${BRAND}`;
  const desc = `مواعيد ونتائج مباريات ${shortDate(date)} بتوقيت القاهرة، حسب البطولة، مع القناة الناقلة لكل مباراة.`;
  const list = byDate.get(date) || [];
  const compCount = new Set(list.map((m) => m.comp)).size;
  const html = layout({
    title,
    desc,
    urlPath: `/day/${date}.html`,
    rel: '../',
    nav: 'home',
    content: dateStrip(date, '../') + dayContent(date, '../', {
      heading: `مباريات ${fullDate(date)}`,
      intro: `${countMatches(list.length)} في ${countComps(compCount)} · كل المواعيد ${TZ_LABEL}.`
    }),
    jsonld: [ldList(`مباريات ${fullDate(date)}`, list), ldCrumbs([{ name: 'الرئيسية', url: `${BASE}/` }, { name: `مباريات ${fullDate(date)}`, url: `${BASE}/day/${date}.html` }])]
  });
  await writeFile(path.join(ROOT, 'day', `${date}.html`), html);
  pages.push({ file: `day/${date}.html`, urlPath: `/day/${date}.html`, priority: '0.8' });
}

// 3) صفحات المسابقات
await rm(path.join(ROOT, 'competition'), { recursive: true, force: true });
await mkdir(path.join(ROOT, 'competition'), { recursive: true });


for (const c of comps) {
  const list = matches.filter((m) => m.comp === c.slug);
  const upcoming = list.filter((m) => m.state === 'upcoming' || m.state === 'live' || m.state === 'postponed');
  const done = list.filter((m) => m.state === 'finished').slice(-8).reverse();
  const groups = dateGroups(upcoming, '../');
  const title = `مواعيد مباريات ${c.name_ar} والقناة الناقلة | ${BRAND}`;
  const desc = `المباريات القادمة في ${c.name_ar} بتوقيت القاهرة مع القناة الناقلة في مصر، وآخر النتائج.`;
  const known = Boolean(c.broadcaster_ar);
  const stRaw = standingsFor(c.slug);
  // أسماء الفرق بالعربية جوه الجدول (البيانات بترجع الأسماء اللاتينية)
  const st = stRaw.ok
    ? { ...stRaw, rows: stRaw.rows.map((r) => ({ ...r, name: (TEAMS_AR[r.id] && TEAMS_AR[r.id].ar) || r.name })) }
    : stRaw;
  const tabs = st.ok
    ? `<div class="tabs" role="tablist" aria-label="أقسام البطولة">
  <button type="button" class="tab is-on" role="tab" id="t-matches" aria-controls="p-matches" aria-selected="true" data-tab="matches">المباريات</button>
  <button type="button" class="tab" role="tab" id="t-table" aria-controls="p-table" aria-selected="false" data-tab="table">جدول</button>
</div>`
    : '';
  const content = `<div class="wrap">
<p class="crumbs"><a href="../index.html">الرئيسية</a> / ${esc(c.name_ar)}</p>
<div class="panel comp-hero">
  ${markChip(c.slug, 'xl')}
  <div class="comp-hero-t">
    <h1>${esc(c.name_ar)}</h1>
    <p class="sub">${esc(c.country_ar)} · ${countMatches(upcoming.length)} قادمة</p>
  </div>
  <span class="bc-chip${known ? '' : ' is-unknown'}">${ICON.tv}${esc(c.broadcaster_ar || 'غير معلن')}</span>
</div>
${adTop}
${c.note_ar ? `<div class="prose"><p>${esc(c.note_ar)}</p></div>` : ''}
${tabs}
<div class="tab-panel" id="p-matches" role="tabpanel" aria-labelledby="t-matches" data-panel="matches">
<h2>المباريات القادمة</h2>
${groups.length ? groups.join('\n') : `<p class="empty">لا توجد مباريات قادمة لهذه البطولة في الفترة المعروضة حاليًا.</p>`}
${done.length ? `<h2>آخر النتائج</h2>
<ul class="matches comp">
${done.map((m) => matchRow(m, '../', { showDate: true, showBc: false })).join('\n')}
</ul>` : ''}
</div>
${st.ok ? `<div class="tab-panel" id="p-table" role="tabpanel" aria-labelledby="t-table" data-panel="table" hidden>
<h2>جدول ${esc(c.short_ar || c.name_ar)}</h2>
${renderStandings(st, esc, { crestOf: crest18, goals: true, hrefOf: (id) => `../team/${id}.html` })}
</div>` : ''}
${newsBlock('../', [...new Set(upcoming.concat(done).flatMap((m) => [m.home.name, m.away.name]))], [c.name_ar, c.short_ar, c.name_en])}
${adIn}
${adBottom}
</div>`;
  const html = layout({
    title,
    desc,
    urlPath: `/competition/${c.slug}.html`,
    rel: '../',
    nav: 'competitions',
    content,
    jsonld: [
      ldList(`مباريات ${c.name_ar}`, upcoming.concat(done)),
      ldCrumbs([{ name: 'الرئيسية', url: `${BASE}/` }, { name: 'البطولات', url: `${BASE}/competitions.html` }, { name: c.name_ar, url: `${BASE}/competition/${c.slug}.html` }])
    ],
    scripts: ['news.js', 'tabs.js', 'live.js']
  });
  await writeFile(path.join(ROOT, 'competition', `${c.slug}.html`), html);
  pages.push({ file: `competition/${c.slug}.html`, urlPath: `/competition/${c.slug}.html`, priority: '0.7' });
}

// 3.5) صفحات الفرق
await rm(path.join(ROOT, 'team'), { recursive: true, force: true });
await mkdir(path.join(ROOT, 'team'), { recursive: true });
let teamCount = 0;
for (const entry of teamIndex.values()) {
  if (!entry.name) continue;
  const html = teamPage(entry);
  if (!html) continue;
  await writeFile(path.join(ROOT, 'team', `${entry.id}.html`), html);
  pages.push({ file: `team/${entry.id}.html`, urlPath: `/team/${entry.id}.html`, priority: '0.5' });
  teamCount += 1;
}
console.log(`team pages: ${teamCount}`);

// 4) صفحات المباريات (البطولات ذات الأولوية)
await rm(path.join(ROOT, 'match'), { recursive: true, force: true });
await mkdir(path.join(ROOT, 'match'), { recursive: true });

function previewParagraph(m) {
  const c = compBySlug.get(m.comp);
  const compNameAr = c?.name_ar || m.comp;
  const roundPart = m.round ? `في الجولة ${m.round} من ${compNameAr}` : `ضمن ${compNameAr}`;
  const when = fullDate(m.date);
  const bc = m.broadcaster_ar;

  if (m.state === 'finished' && m.score) {
    const { home: hs, away: as } = m.score;
    let result;
    if (hs === as) result = `انتهت المباراة بالتعادل ${hs} مقابل ${as}`;
    else if (hs > as) result = `انتهت المباراة بفوز ${m.home.name} على ${m.away.name} بنتيجة ${hs} مقابل ${as}`;
    else result = `انتهت المباراة بفوز ${m.away.name} على ${m.home.name} بنتيجة ${as} مقابل ${hs}`;
    const pens = m.pen ? ` بعد ركلات الترجيح (${m.pen.home} مقابل ${m.pen.away})` : '';
    return `${result}${pens}، في مباراة أقيمت يوم ${when} ${roundPart}. ` +
      (bc ? `القناة الناقلة للبطولة في مصر: ${bc}.` : `لم تُعلن القناة الناقلة لهذه البطولة في مصر.`);
  }

  if (m.state === 'live') {
    // النتيجة والدقيقة مش هنا: ليهم سطر لوحده بيتحدث لحظيًا (data-live-prose)،
    // عشان الفقرة ما تفضلش مكتوب فيها رقم قديم جنب رقم جديد.
    return `المباراة جارية الآن بين ${m.home.name} و${m.away.name}، ${roundPart}. ` +
      (bc ? `القناة الناقلة للبطولة في مصر: ${bc}.` : `لم تُعلن القناة الناقلة لهذه البطولة في مصر.`);
  }

  if (m.state === 'postponed' || m.state === 'cancelled' || m.state === 'abandoned') {
    const verb = m.state === 'postponed' ? 'أُجّلت' : m.state === 'cancelled' ? 'أُلغيت' : 'توقفت';
    return `كانت مباراة ${m.home.name} و${m.away.name} مقررة يوم ${when} الساعة ${m.time_cairo} ${TZ_LABEL}، ${roundPart}، ثم ${verb}. ` +
      (bc ? `القناة الناقلة للبطولة في مصر: ${bc}.` : `لم تُعلن القناة الناقلة لهذه البطولة في مصر.`);
  }

  return `تُقام مباراة ${m.home.name} ضد ${m.away.name} يوم ${when} الساعة ${m.time_cairo} ${TZ_LABEL}، ${roundPart}. ` +
    (bc ? `تُنقل المباراة عبر ${bc}.` : `لم تُعلن القناة الناقلة للمباراة في مصر بعد، وسنحدّث هذه الصفحة عند التأكد.`);
}

for (const m of matches.filter(hasPage)) {
  const c = compBySlug.get(m.comp);
  const detail = withSquadNames(detailById.get(m.id), m);
  const live = m.state === 'live';
  const done = m.state === 'finished';
  const hasScore = m.score && (live || done);
  const scoreTxt = hasScore ? `${Number(m.score.home)} - ${Number(m.score.away)}` : null;

  const title = hasScore
    ? `${m.home.name} ${scoreTxt} ${m.away.name}: ${live ? 'النتيجة مباشرة' : 'النتيجة والأهداف'} | ${BRAND}`
    : `${m.home.name} × ${m.away.name}: الموعد والقناة الناقلة | ${BRAND}`;
  const desc = hasScore
    ? `${m.home.name} ضد ${m.away.name} في ${c.name_ar}: ${live ? `النتيجة الآن ${scoreTxt}` : `انتهت ${scoreTxt}`}${m.pen ? ` (ترجيح ${m.pen.home}-${m.pen.away})` : ''}. ${fullDate(m.date)}، ${c.broadcaster_ar || 'القناة غير معلنة'}.`
    : `${m.home.name} ضد ${m.away.name} في ${c.name_ar}: الموعد ${fullDate(m.date)} الساعة ${m.time_cairo} ${TZ_LABEL}، القناة الناقلة، والنتيجة إن انتهت.`;
  const sameDay = (byDate.get(m.date) || []).filter((x) => x.id !== m.id && hasPage(x)).slice(0, 6);

  // مباراة خلصت: النتيجة النهائية بتتكتب في الهيرو وقت البناء. الشرطة المؤقتة
  // للمباريات الجارية بس، وإلا صفحة المباراة المنتهية بتفضل شايلة "– - –".
  const faceMid = hasScore
    ? (live
        ? scorePlaceholder(' data-live="score"', 'fs is-live')
        : scoreHtml(m.score.home, m.score.away, ' data-live="score"', 'fs')) +
      (m.pen ? `<span class="st">ترجيح ${scoreHtml(m.pen.home, m.pen.away)}</span>` : '') +
      (live ? `<span class="live-pill" data-live="minute">مباشر</span>` : `<span class="st">انتهت</span>`)
    : `<span class="fs is-ko"><bdi>${esc(m.time_cairo)}</bdi></span><span class="st">${esc(stateLabel(m))}</span>`;

  const shareMsg = hasScore
    ? `${m.home.name} ${scoreTxt} ${m.away.name} — ${c.name_ar}${live ? ' (مباشر الآن)' : ''}\n${BASE}/match/${m.id}.html`
    : `${m.home.name} ضد ${m.away.name} — ${c.name_ar}\n${fullDate(m.date)} الساعة ${m.time_cairo} ${TZ_LABEL}\n${BASE}/match/${m.id}.html`;
  const shareHref = `https://wa.me/?text=${encodeURIComponent(shareMsg)}`;

  const hero = `<div class="hero" data-mid="${esc(String(m.id))}" data-state="${esc(m.state)}" data-home="${esc(m.home.name)}" data-away="${esc(m.away.name)}" data-brand="${esc(BRAND)}">
  <div class="hero-top">
    <a class="comp-id" href="../competition/${c.slug}.html">${markChip(c.slug)}<span>${esc(c.name_ar)}${m.round ? ` · الجولة ${esc(m.round)}` : ''}</span></a>
    <span class="bc-chip${m.broadcaster_ar ? '' : ' is-unknown'}">${ICON.tv}${esc(bcText(m))}</span>
    <a class="share-btn" href="${esc(shareHref)}" target="_blank" rel="noopener nofollow" aria-label="مشاركة المباراة على واتساب">${ICON.share}<span>مشاركة</span></a>
  </div>
  <h1 class="faceoff">
    <span class="fteam">${crest(m.home, 48)}<span class="fn">${esc(m.home.name)}</span></span>
    <span class="fmid">${faceMid}</span>
    <span class="fteam">${crest(m.away, 48)}<span class="fn">${esc(m.away.name)}</span></span>
  </h1>
  <p class="hero-when">${ICON.calendar} <b>${esc(fullDate(m.date))}</b> · ${esc(m.time_cairo)} ${esc(TZ_LABEL)}</p>
  ${live ? `<p class="live-note" data-live-note>يتم تحديث النتيجة تلقائيًا.</p>` : ''}
</div>`;

  const scoreBdi = hasScore ? scoreHtml(m.score.home, m.score.away, '', 'sc sc-inline') : '';
  const statusHtml = live
    ? `مباشر الآن · ${hasScore ? scorePlaceholder('', 'sc sc-inline') : ''}`
    : done
      ? `انتهت: ${scoreBdi}${m.pen ? ` (ترجيح ${scoreHtml(m.pen.home, m.pen.away)})` : ''}`
      : esc(stateLabel(m));

  const info = (detail && detail.info) || {};
  const facts = `<dl class="facts">
  <div><dt>الموعد</dt><dd>${esc(fullDate(m.date))} · ${esc(m.time_cairo)} ${esc(TZ_LABEL)}</dd></div>
  <div><dt>البطولة</dt><dd><a href="../competition/${c.slug}.html">${esc(c.name_ar)}</a>${m.round ? ` · الجولة ${esc(m.round)}` : ''}</dd></div>
  <div><dt>القناة الناقلة</dt><dd>${esc(bcText(m))}</dd></div>
  <div><dt>الحالة</dt><dd${live ? ' data-live-facts' : ''}>${statusHtml}</dd></div>
  ${arOrBlank(info.venue) ? `<div><dt>الملعب</dt><dd><bdi>${esc(arOrBlank(info.venue))}</bdi>${arOrBlank(info.city) ? ` · ${esc(arOrBlank(info.city))}` : ''}</dd></div>` : ''}
  ${info.referee ? `<div><dt>الحكم</dt><dd><bdi>${esc(refAr(info.referee) || info.referee)}</bdi></dd></div>` : ''}
</dl>`;

  const nameSources = detail?.squadNameSources || [];
  const namesCredit = nameSources.length ? `<p class="sec-note">أسماء عربية مختارة من ويكيبيديا العربية: ${nameSources.map(page => `<a href="https://ar.wikipedia.org/wiki/${encodeURIComponent(page.replaceAll(' ', '_'))}">${esc(page)}</a>`).join('، ')}. <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.</p>` : '';
  const sections = detail
    ? renderSectionNav(detail, m, esc) +
      renderSummary(detail, m, esc, matches) +
      renderEvents(detail, m, esc) +
      renderStats(detail, m, esc, crest) +
      renderLineups(detail, m, esc, crest) +
      renderRatings(detail, m, esc, crest) + namesCredit
    : '';

  // توقع النتيجة: القسم يُرسم هنا، والأرقام تجيبها الدالة /api/predict.
  // بلا JS يظهر نص واضح بدل أزرار لا تعمل.
  const finalResult = done && m.score
    ? (m.score.home > m.score.away ? 'H' : m.score.home < m.score.away ? 'A' : 'D')
    : '';
  const predict = PREDICT_ON && !live && !done ? `<section class="sec sec-pred" id="predict" aria-labelledby="predict-h"
  data-match="${esc(m.id)}" data-kickoff="${esc(m.kickoff_utc)}" data-result="${finalResult}"
  data-home="${esc(m.home.name)}" data-away="${esc(m.away.name)}" data-state="${esc(m.state)}" data-brand="${esc(BRAND)}">
  <div class="sec-h"><h2 id="predict-h">توقّع النتيجة</h2><span class="sec-n" data-pred-count></span></div>
  <p class="pred-lead">${done ? 'التوقع مقفول بعد انطلاق المباراة.' : 'اختر النتيجة قبل انطلاق المباراة. التوقع يُحفظ بمعرّف مجهول على هذا الجهاز فقط، بلا حساب ولا بريد.'}</p>
  <div class="pred-opts" role="group" aria-label="اختر نتيجة المباراة">
    <button type="button" class="pred-btn" data-pick="H"${done ? ' disabled' : ''}>فوز <bdi>${esc(m.home.name)}</bdi></button>
    <button type="button" class="pred-btn" data-pick="D"${done ? ' disabled' : ''}>تعادل</button>
    <button type="button" class="pred-btn" data-pick="A"${done ? ' disabled' : ''}>فوز <bdi>${esc(m.away.name)}</bdi></button>
  </div>
  <p class="pred-msg" data-pred-msg></p>
  <div class="pred-split" data-pred-split hidden></div>
  <noscript><p class="sec-note">التوقعات تحتاج تشغيل JavaScript في المتصفح.</p></noscript>
</section>` : '';

  const jsonld = {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: `${m.home.name} × ${m.away.name}`,
    description: desc,
    startDate: m.kickoff_cairo,
    endDate: m.kickoff_cairo,
    eventStatus: m.state === 'cancelled'
      ? 'https://schema.org/EventCancelled'
      : m.state === 'postponed' ? 'https://schema.org/EventPostponed' : 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    url: `${BASE}/match/${m.id}.html`,
    inLanguage: 'ar',
    competitor: [
      { '@type': 'SportsTeam', name: m.home.name },
      { '@type': 'SportsTeam', name: m.away.name }
    ],
    organizer: { '@type': 'SportsOrganization', name: c.name_ar }
  };
  if (info.venue) jsonld.location = { '@type': 'Place', name: info.venue };

  const content = `<div class="wrap">
<p class="crumbs"><a href="../index.html">الرئيسية</a> / <a href="../competition/${c.slug}.html">${esc(c.name_ar)}</a></p>
${hero}
${adTop}
${facts}
${predict}
${sections}
${newsBlock('../', [m.home.name, m.away.name, m.home.name_en, m.away.name_en], [c.name_ar, c.short_ar])}
${sameDay.length ? `<h2>مباريات أخرى في نفس اليوم</h2>
<ul class="matches comp">
${sameDay.map((x) => matchRow(x, '../', { showComp: true })).join('\n')}
</ul>` : ''}
${adIn}
<div class="prose">
  <h2>عن المباراة</h2>
  <p>${esc(previewParagraph(m))}</p>
  ${live ? `<p data-live-prose>${liveScoreLine(m)}</p>` : ''}
  <p>المواعيد معروضة ${esc(TZ_LABEL)}. القناة الناقلة معلومة عامة عن البطولة، وقد تتغير قبل انطلاق المباراة، فالأفضل مراجعة القناة نفسها في يوم المباراة.</p>
</div>
${adBottom}
</div>`;

  const card = shareCard(m.id);
  const html = layout({
    title,
    desc,
    urlPath: `/match/${m.id}.html`,
    rel: '../',
    nav: 'competitions',
    content,
    jsonld: [jsonld, ldCrumbs([{ name: 'الرئيسية', url: `${BASE}/` }, { name: c.name_ar, url: `${BASE}/competition/${c.slug}.html` }, { name: `${m.home.name} × ${m.away.name}`, url: `${BASE}/match/${m.id}.html` }])],
    og: { image: card, alt: hasScore ? `${m.home.name} ${scoreTxt} ${m.away.name} — ${c.name_ar}` : `${m.home.name} ضد ${m.away.name} — ${c.name_ar}` },
    scripts: ['predict.js', 'live.js', 'news.js', 'match-alerts.js', 'match-timeline.js']
  });
  await writeFile(path.join(ROOT, 'match', `${m.id}.html`), arTeamText(html));
  pages.push({ file: `match/${m.id}.html`, urlPath: `/match/${m.id}.html`, priority: '0.6' });
}

// 5) النتائج
{
  const dates = [...byDate.keys()].filter((d) => (byDate.get(d) || []).some((m) => m.state === 'finished')).sort().reverse();
  const blocks = dates.map((d) => `<section class="comp">
  <div class="comp-h">
    <a class="comp-id" href="${d === homeDate ? 'index.html' : `day/${d}.html`}">
      <span class="comp-t"><span class="comp-n">${esc(fullDate(d))}</span><span class="comp-c">${countMatches((byDate.get(d) || []).filter((m) => m.state === 'finished').length)} منتهية</span></span>
    </a>
  </div>
  <ul class="matches">
${(byDate.get(d) || []).filter((m) => m.state === 'finished').map((m) => matchRow(m, '', { showComp: true })).join('\n')}
  </ul>
</section>`).join('\n');
  const content = `<div class="wrap">
<h1>نتائج المباريات</h1>
<p class="sub">نتائج المباريات المنتهية في البطولات التي نتابعها، من ${esc(shortDate(windowFrom))} إلى ${esc(shortDate(windowTo))}، ${esc(TZ_LABEL)}.</p>
${adTop}
${blocks || '<p class="empty">لا توجد نتائج في الفترة المعروضة حاليًا.</p>'}
${adBottom}
</div>`;
  const html = layout({
    title: `نتائج مباريات كرة القدم | ${BRAND}`,
    desc: `نتائج المباريات المنتهية في الدوري المصري ودوري أبطال أوروبا والدوريات الأوروبية الكبرى، ${TZ_LABEL}.`,
    urlPath: '/results.html',
    rel: '',
    nav: 'results',
    content
  });
  await writeFile(path.join(ROOT, 'results.html'), html);
  pages.push({ file: 'results.html', urlPath: '/results.html', priority: '0.7' });
}

// 6) فهرس المسابقات
{
  const cards = comps.map((c) => {
    const list = matches.filter((m) => m.comp === c.slug);
    const next = list.find((m) => m.state === 'upcoming' || m.state === 'live');
    const count = list.filter((m) => m.state === 'upcoming').length;
    const known = Boolean(c.broadcaster_ar);
    return `<a class="card" href="competition/${c.slug}.html">
  ${markChip(c.slug)}
  <span class="card-t">
    <b>${esc(c.name_ar)}</b>
    <span>${esc(c.country_ar)} · ${countMatches(count)} قادمة${next ? ` · أقربها ${esc(shortDate(next.date))} ${esc(next.time_cairo)}` : ''}</span>
  </span>
  <span class="bc-chip${known ? '' : ' is-unknown'}">${ICON.tv}${esc(c.broadcaster_ar || 'غير معلن')}</span>
</a>`;
  }).join('\n');
  const content = `<div class="wrap">
<h1>البطولات التي نتابعها</h1>
<p class="sub">${countComps(comps.length)}، والقناة الناقلة لكل بطولة في مصر.</p>
${adTop}
<div class="cards">
${cards}
</div>
${adBottom}
</div>`;
  const html = layout({
    title: `المسابقات والقنوات الناقلة | ${BRAND}`,
    desc: `قائمة البطولات التي يتابعها الموقع: الدوري المصري الممتاز، دوري أبطال أوروبا، الدوري الإنجليزي والإسباني والإيطالي، الدوري السعودي، والبطولات الأفريقية والآسيوية.`,
    urlPath: '/competitions.html',
    rel: '',
    nav: 'competitions',
    content
  });
  await writeFile(path.join(ROOT, 'competitions.html'), html);
  pages.push({ file: 'competitions.html', urlPath: '/competitions.html', priority: '0.6' });
}

// 7) الصفحات الثابتة
const statics = [
  {
    file: 'about.html',
    title: `عن الموقع | ${BRAND}`,
    desc: `كيف يعمل ${BRAND}: طريقة تحديد القنوات الناقلة، وما لا نفعله.`,
    h1: 'عن الموقع',
    body: `<p>${esc(BRAND)} موقع عربي لمتابعة مواعيد مباريات كرة القدم والقنوات الناقلة والنتائج، مع تركيز على ما يتابعه الجمهور في مصر: الدوري المصري الممتاز، البطولات الأوروبية الكبرى، والدوري السعودي، والبطولات الأفريقية والآسيوية.</p>
<h2>من أين تأتي البيانات</h2>
<p>كل المواعيد معروضة ${esc(TZ_LABEL)}.</p>
<h2>القنوات الناقلة</h2>
<p>القناة الناقلة تُحدَّد يدويًا لكل بطولة بناءً على حقوق البث المعلنة في مصر والشرق الأوسط، لا لكل مباراة على حدة. عندما لا نتأكد من القناة نكتب «غير معلن» بدلًا من التخمين.</p>
<h2>ما لا نفعله</h2>
<ul>
<li>لا ننشر توقعات ولا نسب فوز ولا إحصاءات لم تأتِ من البيانات.</li>
<li>لا ننشر أخبارًا غير مؤكدة أو أرقامًا منسوبة لمصادر مجهولة.</li>
<li>لا نستخدم حاليًا أي أداة تحليل أو تتبّع.</li>
</ul>
<h2>إخلاء مسؤولية</h2>
<p>الموقع غير تابع لأي نادٍ أو اتحاد أو قناة. المواعيد والنتائج قد تتأخر أو تخطئ، والمرجع النهائي هو الجهة المنظمة والقناة الناقلة. شعارات الأندية ملك لأنديتها وتُعرض هنا للتعريف فقط.</p>`
  },
  {
    file: 'privacy.html',
    title: `الخصوصية | ${BRAND}`,
    desc: `إحنا مش بنسألك عن اسمك ولا إيميلك. تعرف هنا إيه اللي بيتخزن على جهازك وإيه اللي بيوصلنا.`,
    h1: 'الخصوصية',
    body: `<p>إحنا مش بنسألك عن اسمك ولا إيميلك عشان تستخدم الموقع. مفيش تسجيل ومفيش حساب.</p>
<h2>اللي بيتخزن على جهازك</h2>
<p>فريقك المفضل وتوقعك في الماتشات بيتخزنوا في المتصفح اللي انت بتستخدمه. إحنا مش بنشوفهم ومش بنعرف مين انت.</p>
<p>وتوقعك بيتحفظ كذلك على السيرفر بشكل مجهول، من غير اسم ولا إيميل ولا رقم، عشان نقدر نحسب نسبة اللي توقعوا صح.</p>
<h2>لو كلمتنا</h2>
<p>لو بعت رسالة من صفحة <a href="contact.html">التواصل</a> الاسم والإيميل والرسالة بيوصلوا على بريدنا عشان نقدر نرد عليك. مش بنستخدمهم في أي حاجة تانية ومش بنبيعهم لحد.</p>
<h2>الإحصائيات وصور الأندية</h2>
<p>بنشوف من Cloudflare Web Analytics أرقام مجملة عن عدد الزيارات والصفحات، مش عن أشخاص، ومش بيتربط زيارة بحد.</p>
<p>صور شعارات الأندية بتيجي من خدمة صور مزود البيانات، فالمتصفح بيطلبها من عندهم، وزي أي خدمة صور بيشوفوا عنوان الـ IP بتاعك.</p>
<h2>لو عايز حاجة تتمسح</h2>
<p>كلمنا وهنشيلها.</p>`
  },
{
  file: "match-time-cairo.html",
  title: "الماتش الساعة كام في مصر؟ دليل تحويل مواعيد المباريات",
  desc: "الفارق بين توقيت القاهرة وتوقيت لندن وأوروبا وأمريكا والخليج، مع تواريخ تغيير التوقيت الصيفي في 2026 وأمثلة محسوبة لكل بطولة.",
  h1: "الماتش الساعة كام في مصر؟",
  body: String.raw`<style>
.gd-table { width:100%; border-collapse:collapse; font-size:12.5px; table-layout:fixed; }
.gd-table th, .gd-table td { padding:9px 8px; border-top:1px solid var(--line); text-align:start; vertical-align:top; }
.gd-table thead th { color:var(--muted); font-size:11.5px; font-weight:600; border-top:0; }
.gd-table tbody th { font-weight:700; color:var(--ink); }
.gd-table td { color:var(--ink-2); }
.gd-table td[dir="ltr"] { white-space:nowrap; font-variant-numeric:tabular-nums; }
.gd-table th:first-child, .gd-table td:first-child { width:46%; }
.gd-table tr:last-child th, .gd-table tr:last-child td { border-bottom:0; }
.gd-faq details { border-top:1px solid var(--line); padding:10px 0; }
.gd-faq details:first-of-type { border-top:0; }
.gd-faq summary { cursor:pointer; font-weight:700; font-size:13.5px; }
.gd-faq p { margin:8px 0 0; color:var(--ink-2); font-size:13px; line-height:1.75; }
@media (max-width:430px) { .gd-table { font-size:11.5px; } .gd-table th, .gd-table td { padding:8px 6px; } }
</style>

<div class="panel">
  <p class="sub">الفارق بين القاهرة وكل بطولة في الموقع، بتاريخ تغيير التوقيت الصيفي، وأمثلة محسوبة.</p>
  <div class="prose">
    <p><b>الإجابة السريعة:</b> القاهرة متقدمة على إنجلترا ساعتين وعلى أوروبا الوسطى ساعة، وعلى نيويورك 7 ساعات، والخليج متقدم عليها ساعة في الشتاء. لكن التواريخ اللي بتتغير فيها الساعة في مصر وأوروبا وأمريكا مش واحدة، فالفارق بيتحرك مرتين في السنة: ساعة واحدة مع أوروبا من 29 مارس لـ24 أبريل، و3 ساعات مع إنجلترا من 25 لـ30 أكتوبر.</p>
  </div>
</div>

<div class="panel">
  <div class="panel-h"><h2>الفارق في 2026</h2></div>
  <table class="gd-table">
    <thead><tr><th scope="col">المنطقة</th><th scope="col">الفارق في معظم السنة</th><th scope="col">الاستثناءات</th></tr></thead>
    <tbody>
      <tr><th scope="row">إنجلترا (لندن)</th><td>القاهرة متقدمة ساعتين</td><td>من 29 مارس لـ24 أبريل: ساعة واحدة؛ من 25 لـ30 أكتوبر: 3 ساعات</td></tr>
      <tr><th scope="row">أوروبا الوسطى: إسبانيا، إيطاليا، ألمانيا، فرنسا</th><td>القاهرة متقدمة ساعة</td><td>من 29 مارس لـ24 أبريل: نفس التوقيت؛ من 25 لـ30 أكتوبر: ساعتين</td></tr>
      <tr><th scope="row">أمريكا الشرقية (نيويورك)</th><td>القاهرة متقدمة 7 ساعات</td><td>من 8 مارس لـ24 أبريل: 6 ساعات؛ من 30 أكتوبر لـ1 نوفمبر: 6 ساعات</td></tr>
      <tr><th scope="row">السعودية والإمارات وتركيا (توقيت ثابت +3)</th><td>الخليج متقدم ساعة واحدة في الشتاء</td><td>في صيف مصر (من 24 أبريل لـ29 أكتوبر): نفس توقيت القاهرة بالظبط</td></tr>
    </tbody>
  </table>
  <p class="sec-note">لو الساعة في البلد اللي فيها الماتش 20:00: زوّد ساعتين لإنجلترا، وساعة لأوروبا الوسطى، و7 ساعات لنيويورك، وانقص ساعة من توقيت الخليج في الشتاء.</p>
</div>

<div class="panel">
  <div class="panel-h"><h2>ليه الفارق بيتغيّر؟</h2></div>
  <div class="prose">
    <p>مصر بتقدّم الساعة آخر جمعة في أبريل وبترجّعها آخر خميس في أكتوبر. في 2026 ده معناه إن الساعة بتقدّم يوم 24 أبريل وبترجع مع بداية يوم 30 أكتوبر.</p>
    <p>بريطانيا وأوروبا بتغيّر آخر أحد في مارس وآخر أحد في أكتوبر (29 مارس و25 أكتوبر في 2026)، وأمريكا بتغيّر تاني أحد في مارس وأول أحد في نوفمبر (8 مارس و1 نوفمبر).</p>
    <p>يعني في الفترة من 29 مارس لـ24 أبريل أوروبا تكون قدّمت ساعتها ومصر لسه، فالفارق مع لندن ينزل لساعة واحدة. وبين 25 و29 أكتوبر بيحصل العكس: مصر لسه على الصيف وأوروبا رجّعت ساعتها، فالفارق يطلع 3 ساعات مع لندن.</p>
  </div>
</div>

<div class="panel">
  <div class="panel-h"><h2>أمثلة محسوبة</h2></div>
  <table class="gd-table">
    <thead><tr><th scope="col">الماتش</th><th scope="col">المحلي</th><th scope="col">القاهرة</th></tr></thead>
    <tbody>
<tr><th scope="row">مباراة في لندن (منتصف ديسمبر)</th><td dir="ltr">20:00</td><td dir="ltr">22:00</td></tr>
<tr><th scope="row">مباراة في لندن (10 أبريل، جوه نافذة التوقيت)</th><td dir="ltr">20:00</td><td dir="ltr">21:00</td></tr>
<tr><th scope="row">مباراة في لندن (27 أكتوبر، جوه نافذة التوقيت)</th><td dir="ltr">20:00</td><td dir="ltr">23:00</td></tr>
<tr><th scope="row">مباراة في مدريد أو ميلانو (منتصف ديسمبر)</th><td dir="ltr">21:00</td><td dir="ltr">22:00</td></tr>
<tr><th scope="row">مباراة في الرياض أو دبي (منتصف ديسمبر)</th><td dir="ltr">21:00</td><td dir="ltr">20:00</td></tr>
<tr><th scope="row">مباراة في نيويورك (منتصف ديسمبر)</th><td dir="ltr">15:00</td><td dir="ltr">22:00</td></tr>
    </tbody>
  </table>
  <p class="sec-note">كل سطر محسوب من قاعدة بيانات المناطق الزمنية نفسها اللي المتصفح بيستخدمها، مش بحساب يدوي. لاحظ إن نفس ماتش الساعة 8 مساءً في لندن بيتحوّل لـ21:00 في نص أبريل و23:00 في آخر أكتوبر.</p>
</div>

<div class="panel">
  <div class="panel-h"><h2>بطولة ببطولة</h2></div>
  <table class="gd-table">
    <thead><tr><th scope="col">البطولة</th><th scope="col">التوقيت اللي بتتكتب بيه</th><th scope="col">تحويلها للقاهرة</th></tr></thead>
    <tbody>
      <tr><th scope="row">الدوري المصري ودوري أبطال أفريقيا</th><td>توقيت القاهرة</td><td>زي ما هي</td></tr>
      <tr><th scope="row">الدوري الإنجليزي والاسكتلندي</th><td>توقيت لندن</td><td>زوّد ساعتين (ساعة من 29 مارس لـ24 أبريل، و3 ساعات من 25 لـ30 أكتوبر)</td></tr>
      <tr><th scope="row">الدوري الإسباني والإيطالي والألماني والفرنسي والهولندي والبرتغالي</th><td>توقيت وسط أوروبا</td><td>زوّد ساعة (نفس توقيت القاهرة من 29 مارس لـ24 أبريل، وساعتين من 25 لـ30 أكتوبر)</td></tr>
      <tr><th scope="row">دوري أبطال أوروبا والدوري الأوروبي ودوري المؤتمر</th><td>توقيت وسط أوروبا</td><td>زي الأندية الأوروبية: ساعة في المعتاد</td></tr>
      <tr><th scope="row">الدوري السعودي والإماراتي والتركي</th><td>+3 ثابت</td><td>ناقص ساعة في الشتاء، ونفس التوقيت في صيف مصر</td></tr>
    </tbody>
  </table>
  <p class="sec-note">التحويل ده على التوقيت المكتوب في جدول البطولة. لكن الموعد نفسه بيتحرك قبل المباراة لما القناة تختار ميعاد تاني أو الماتش يتأجل، وده اللي بيعمل الفرق بين جدول اتنشر في أغسطس وجدول الأسبوع نفسه.</p>
</div>

<div class="panel">
  <div class="panel-h"><h2>مش محتاج تحسب</h2></div>
  <div class="prose">
    <p>كل المواعيد في الملعب معروضة بتوقيت القاهرة جاهزة، والقناة الناقلة جنب كل مباراة. ابدأ من <a href="../index.html">مباريات اليوم</a>، أو افتح <a href="../competitions.html">البطولات</a> واختار الدوري اللي بتتابعه.</p>
  </div>
  <div class="cards">
    <a class="card" href="../index.html"><div class="card-t"><b>مباريات اليوم</b><span>مواعيد النهارده والقنوات الناقلة بتوقيت القاهرة</span></div></a>
    <a class="card" href="../competitions.html"><div class="card-t"><b>البطولات</b><span>الدوري المصري والأوروبي والخليجي والأفريقي</span></div></a>
    <a class="card" href="../competition/egyptian-premier-league"><div class="card-t"><b>الدوري المصري الممتاز</b><span>المباريات القادمة وجدول الترتيب</span></div></a>
  </div>
</div>

<div class="panel gd-faq">
  <div class="panel-h"><h2>أسئلة شائعة</h2></div>
<details><summary>الماتش مكتوب 20:00 بتوقيت لندن، يبقى كام في مصر؟</summary><p>22:00 في معظم السنة. من 29 مارس لـ24 أبريل بتقدّم إنجلترا ساعتها قبل مصر، فالفارق يبقى ساعة واحدة والماتش 21:00. ومن 25 لـ30 أكتوبر بيبقى الفارق 3 ساعات والماتش 23:00.</p></details>
<details><summary>الماتش في السعودية 21:00، الساعة كام في مصر؟</summary><p>20:00 في الشتاء، لأن السعودية على +3 ومصر على +2. وفي صيف مصر الساعة بتتساوى: الماتش 21:00 في البلدين.</p></details>
<details><summary>هل مصر بتغيّر توقيتها الصيفي؟</summary><p>أيوه. العمل بالتوقيت الصيفي بيبدأ آخر جمعة في أبريل (24 أبريل 2026) وينتهي آخر خميس في أكتوبر (29 أكتوبر 2026)، والساعة بترجع مع بداية يوم الجمعة 30 أكتوبر.</p></details>
<details><summary>ليه الفارق مع أوروبا بيتغيّر مرتين في السنة؟</summary><p>لأن مصر وأوروبا وأمريكا مش بيغيّروا في نفس اليوم. بين 29 مارس و24 أبريل أوروبا تكون قدّمت ساعتها ومصر لسه، وبين 25 و29 أكتوبر مصر تكون لسه على الصيف وأوروبا رجّعت ساعتها.</p></details>
<details><summary>مباراة الساعة 3 العصر في إنجلترا، بتوقيت نيويورك؟</summary><p>10 صباحًا في معظم السنة، لأن الفارق بين لندن ونيويورك 5 ساعات. وبيبقى 11 صباحًا من 8 لـ29 مارس ومن 25 أكتوبر لـ1 نوفمبر.</p></details>
</div>`,
}
];

for (const s of statics) {
  const html = layout({
    title: s.title,
    desc: s.desc,
    urlPath: `/${s.file}`,
    rel: '',
    nav: '',
    content: `<div class="wrap">
<h1>${esc(s.h1)}</h1>
<div class="prose">
${s.body}
</div>
</div>`
  });
  await writeFile(path.join(ROOT, s.file), html);
  pages.push({ file: s.file, urlPath: `/${s.file}`, priority: '0.3' });
}

// 7ب) صفحة التواصل — الإعدادات كلها في site.contact داخل data/competitions.json
{
  const phone = CONTACT.phone_display || '';
  const tel = CONTACT.phone_tel || phone;
  const wa = CONTACT.whatsapp || '';
  const endpoint = CONTACT.form_endpoint || '';
  const formOn = CONTACT.form === 'formsubmit' && Boolean(endpoint);

  const direct = `<div class="panel">
    <div class="panel-h"><span class="ico">${ICON.phone}</span><h2>تواصل مباشر</h2></div>
    ${phone ? `<div class="phone-row"><a class="phone" href="tel:${esc(tel)}" dir="ltr">${esc(phone)}</a></div>
    <p class="phone-hint">اضغط الرقم للاتصال، أو أرسل رسالة واتساب مباشرة.</p>` : ''}
    ${wa ? `<div class="contact-actions"><a class="wa-btn" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">${ICON.chat}راسلنا على واتساب</a></div>` : ''}
  </div>`;

  const form = formOn
    ? `<form class="panel" id="contact-form" action="${esc(endpoint)}" method="POST">
    <div class="panel-h"><span class="ico">${ICON.chat}</span><h2>أرسل رسالة</h2></div>
    <div class="form-body">
      <div class="field">
        <label for="cf-name">الاسم</label>
        <input id="cf-name" name="name" type="text" autocomplete="name" required maxlength="60" placeholder="اسمك" dir="auto">
      </div>
      <div class="field">
        <label for="cf-email">البريد الإلكتروني</label>
        <input id="cf-email" name="email" type="email" autocomplete="email" required maxlength="120" placeholder="name@example.com" dir="ltr">
      </div>
      <div class="field">
        <label for="cf-msg">الرسالة</label>
        <textarea id="cf-msg" name="message" required maxlength="1200" placeholder="اكتب ملاحظتك هنا" dir="auto"></textarea>
      </div>
      <input type="text" name="_honey" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
      <input type="hidden" name="_subject" value="${esc(CONTACT.form_subject || `رسالة من ${BRAND}`)}">
      <button class="btn" type="submit">${ICON.chat}أرسل الرسالة</button>
      <p class="form-note">${ICON.info}<span>نحتاج بريدك لنقدر نرد عليك، ولا يظهر على الموقع ولا يدخل أي قائمة بريدية.</span></p>
      <p class="form-status" role="status" aria-live="polite"></p>
    </div>
    <div class="form-done" tabindex="-1" hidden>
      <span class="done-ico">${ICON.check}</span>
      <h3>وصلت رسالتك</h3>
      <p>هرد عليك في أقرب وقت على البريد اللي كتبته.</p>
    </div>
  </form>`
    : `<div class="panel">
    <div class="panel-h"><span class="ico">${ICON.chat}</span><h2>نموذج التواصل</h2></div>
    <p class="phone-hint" style="margin:0">نموذج التواصل غير مفعّل حاليًا. استخدم واتساب في الصفحة نفسها.</p>
  </div>`;

  const content = `<div class="wrap">
<p class="crumbs"><a href="index.html">الرئيسية</a> / اتصل بنا</p>
<h1>اتصل بنا</h1>
<p class="sub">ملاحظة على موعد أو قناة ناقلة، أو اقتراح لتحسين الموقع؟ راسلنا وسنراجعها.</p>
<div class="contact-grid">
${direct}
${form}
</div>
<div class="prose">
  <h2>تصحيح موعد أو قناة</h2>
  <p>إذا لاحظت موعدًا أو قناة ناقلة غير صحيحة، أرسل لنا اسم المباراة واليوم، وسنراجعها. القنوات تُراجع يدويًا مع بداية كل موسم أو عند تغيّر حقوق البث.</p>
  <h2>عن الإعلانات</h2>
  <p>لا نستقبل طلبات إعلانية مباشرة في هذه المرحلة.</p>
</div>
</div>`;

  const html = layout({
    title: `اتصل بنا | ${BRAND}`,
    desc: `كيف تتواصل مع إدارة الموقع، وكيف تُبلّغ عن موعد أو قناة ناقلة غير صحيحة.`,
    urlPath: '/contact.html',
    rel: '',
    nav: '',
    content
  });
  await writeFile(path.join(ROOT, 'contact.html'), html);
  pages.push({ file: 'contact.html', urlPath: '/contact.html', priority: '0.3' });
}

// 7.5) صفحات الهدافين
{
  const table = (comp, rows, esc) => `<div class="stb-wrap">
<table class="stb">
<thead><tr>
<th scope="col" class="stb-pos">#</th>
<th scope="col" class="stb-team">اللاعب</th>
<th scope="col" class="stb-team">الفريق</th>
<th scope="col" class="stb-pts">أهداف</th>
</tr></thead>
<tbody>${rows.map((r, i) => `<tr>
<td class="stb-pos"><span class="stb-chip">${i + 1}</span></td>
<th scope="row" class="stb-team"><span class="stb-nm">${esc(r.name)}</span></th>
<td class="stb-team"><span class="stb-nm">${esc(r.team)}</span></td>
<td class="stb-pts">${r.goals}</td>
</tr>`).join('')}</tbody>
</table>
</div>`;

  const published = [...scorersByComp.values()].filter((r) => r.ok).sort((a, b) => b.matches - a.matches);
  const bySlug = new Map(comps.map((c) => [c.slug, c]));

  await mkdir(path.join(ROOT, 'scorers'), { recursive: true });

  for (const r of published) {
    const c = bySlug.get(r.comp);
    if (!c) continue;
    const title = `هدافو ${c.name_ar} | ${BRAND}`;
    const desc = `ترتيب هدافي ${c.name_ar} هذا الموسم، محسوب من أهداف كل مباراة منتهية.`;
    const content = `<div class="wrap">
<p class="crumbs"><a href="../index.html">الرئيسية</a> / <a href="../scorers.html">الهدافون</a> / ${esc(c.name_ar)}</p>
<h1>هدافو ${esc(c.name_ar)}</h1>
<p class="sub">${countMatches(r.matches)} منتهية · ${r.goals} هدف</p>
${table(r.comp, r.rows, esc)}
<p class="stb-note">الأهداف محسوبة من أحداث كل مباراة، ومجموعها في كل مباراة مطابق للنتيجة المنشورة. الأهداف العكسية لا تُحسب للاعب.</p>
<p class="crumbs"><a href="../competition/${c.slug}.html">كل مباريات ${esc(c.short_ar || c.name_ar)} وجدولها</a></p>
</div>`;
    const html = layout({
      title,
      desc,
      urlPath: `/scorers/${c.slug}.html`,
      rel: '../',
      nav: 'competitions',
      ads: 'single',
      content,
      jsonld: ldCrumbs([{ name: 'الرئيسية', url: `${BASE}/` }, { name: 'الهدافون', url: `${BASE}/scorers.html` }, { name: c.name_ar, url: `${BASE}/scorers/${c.slug}.html` }]),
      scripts: ['live.js']
    });
    await writeFile(path.join(ROOT, 'scorers', `${c.slug}.html`), html);
    pages.push({ file: `scorers/${c.slug}.html`, urlPath: `/scorers/${c.slug}.html`, priority: '0.5' });
  }

  const list = published.map((r) => {
    const c = bySlug.get(r.comp);
    if (!c) return '';
    const top3 = r.rows.slice(0, 3).map((x, i) => `<tr><td class="stb-pos"><span class="stb-chip">${i + 1}</span></td><th scope="row" class="stb-team"><span class="stb-nm">${esc(x.name)}</span></th><td class="stb-team"><span class="stb-nm">${esc(x.team)}</span></td><td class="stb-pts">${x.goals}</td></tr>`).join('');
    return `<div class="panel">
  <div class="panel-h"><span class="ico">${ICON.trophy || ''}</span><h2><a href="scorers/${c.slug}.html">هدافو ${esc(c.name_ar)}</a></h2></div>
  <div class="stb-wrap"><table class="stb"><tbody>${top3}</tbody></table></div>
  <p class="stb-note">${countMatches(r.matches)} منتهية · ${r.goals} هدف</p>
</div>`;
  }).join('\n');

  const content = `<div class="wrap">
<p class="crumbs"><a href="index.html">الرئيسية</a> / الهدافون</p>
<h1>الهدافون</h1>
<p class="sub">ترتيب هدافي كل بطولة، محسوب من أهداف المباريات المنتهية.</p>
${list}
<p class="stb-note">البطولات التي لا تتوفر لها أحداث أهداف كاملة لا يظهر لها جدول هنا.</p>
</div>`;
  const html = layout({
    title: `الهدافون | ${BRAND}`,
    desc: 'ترتيب هدافي البطولات المعروضة في الموقع، محسوب من أهداف كل مباراة منتهية.',
    urlPath: '/scorers.html',
    rel: '',
    nav: 'competitions',
    ads: 'single',
    content,
    jsonld: ldCrumbs([{ name: 'الرئيسية', url: `${BASE}/` }, { name: 'الهدافون', url: `${BASE}/scorers.html` }]),
    scripts: ['live.js']
  });
  await writeFile(path.join(ROOT, 'scorers.html'), html);
  pages.push({ file: 'scorers.html', urlPath: '/scorers.html', priority: '0.6' });
}

// 8) صفحة 404
{
  const html = layout({
    title: `الصفحة غير موجودة | ${BRAND}`,
    desc: 'الصفحة التي تبحث عنها غير موجودة.',
    urlPath: '/404.html',
    rel: '',
    nav: '',
    noindex: true,
    content: `<div class="wrap">
<h1>الصفحة غير موجودة</h1>
<p class="sub">الرابط الذي فتحته غير صحيح أو أن الصفحة لم تعد موجودة.</p>
<div class="prose">
<p>جرّب أحد هذه الروابط:</p>
<ul>
<li><a href="index.html">مباريات اليوم</a></li>
<li><a href="results.html">النتائج</a></li>
<li><a href="competitions.html">البطولات والقنوات الناقلة</a></li>
</ul>
</div>
</div>`
  });
  await writeFile(path.join(ROOT, '404.html'), html);
}

// 9) sitemap.xml + robots.txt
{
  // ---------------------------------------------------------------------------
// نسخة الـ Service Worker: ملفات assets بتتخزن بـ stale-while-revalidate، فلو
// اسم الكاش ثابت الزائر بيفضل يشوف CSS قديم بعد كل نشر. بنحسب بصمة من ملفات
// الأصول ونحطها في اسم الكاش، فأول زيارة بعد النشر بتعمل كاش جديد وتمسح القديم.
// ---------------------------------------------------------------------------
try {
  const stamp = ASSET_V;
  const swPath = path.join(ROOT, 'sw.js');
  const swSrc = await readFile(swPath, 'utf8');
  const next = swSrc.replace(/const VERSION = '[^']*';/, `const VERSION = 'almalab-sw-${stamp}';`);
  if (next !== swSrc) await writeFile(swPath, next, 'utf8');
  console.log(`service worker cache: almalab-sw-${stamp}`);
} catch (err) {
  console.warn('service worker version not updated:', err.message);
}

const urls = pages
    .map((p) => `  <url>\n    <loc>${BASE}${servedPath(p.urlPath)}</loc>\n    <lastmod>${data.window.today}</lastmod>\n    <changefreq>${p.urlPath === '/' ? 'hourly' : 'daily'}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`)
    .join('\n');
  await writeFile(
    path.join(ROOT, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    'utf8'
  );
  await writeFile(
    path.join(ROOT, 'robots.txt'),
    `User-agent: *\nAllow: /\nDisallow: /404.html\n\nSitemap: ${BASE}/sitemap.xml\n`,
    'utf8'
  );
}

console.log(`built ${pages.length} pages`);
console.log(`home date: ${homeDate} | window ${windowFrom} → ${windowTo}`);
console.log(`match pages: ${matches.filter(hasPage).length} | day pages: ${byDate.size - 1}`);
console.log(`competition marks: ${Object.keys(compMarks).length}/${comps.length} | contact form: ${CONTACT.form || 'off'}`);
