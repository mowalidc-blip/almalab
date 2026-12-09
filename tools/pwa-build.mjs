#!/usr/bin/env node
/* ============================================================================
   tools/pwa-build.mjs — طبقة التطبيق (PWA) لموقع "الملعب"
   ----------------------------------------------------------------------------
   بيتشغّل بعد tools/build-pages.mjs، وبيعمل ٣ حاجات:

   1) يبني بيانات الإشعارات من الصفحات اللي اتولدت فعلاً:
        data/pwa/comps.json            — البطولات وفرقها (لواجهة الاختيار)
        data/pwa/fixtures/YYYY-MM-DD.json — مباريات كل يوم (للـ Worker)
        data/pwa/index.json            — الأيام المتاحة
      المصدر هو صفحات match/*.html (فيها startDate واسم البطولة والفرق)
      وصفحات competition/*.html (فيها الفرق باختصاراتها). مفيش أي مصدر تاني
      مطلوب، فالسكريبت مبيتكسرش لو شكل data/fixtures.json اتغير.

   2) يكتب assets/pwa-config.js من pwa.config.json (رابط الـ Worker + مفتاح VAPID).

   3) يحقن في كل صفحة HTML: المانيفست، أيقونة الآيفون، ستايل وزر المتابعة،
      ورابط الصفحة في الفوتر. كل الحقن متعلّم بـ <!--pwa:...--> فالتشغيل
      التاني مش بيكرر حاجة.

   الاستخدام:
      node tools/pwa-build.mjs            # من جذر المشروع
      node tools/pwa-build.mjs --check    # يتأكد إن كل حاجة تمام من غير كتابة
   ========================================================================== */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const CHECK_ONLY = process.argv.includes('--check');

const CAIRO_TZ = 'Africa/Cairo';
const warnings = [];

/* ------------------------------------------------------------------ أدوات */

function read(path) {
  return readFileSync(path, 'utf8');
}

function write(relPath, content) {
  const full = join(ROOT, relPath);
  mkdirSync(dirname(full), { recursive: true });
  const before = existsSync(full) ? readFileSync(full, 'utf8') : null;
  if (before === content) return false;
  if (!CHECK_ONLY) writeFileSync(full, content, 'utf8');
  return true;
}

function writeJson(relPath, value) {
  return write(relPath, JSON.stringify(value) + '\n');
}

function listDir(relDir) {
  const full = join(ROOT, relDir);
  if (!existsSync(full)) return [];
  return readdirSync(full).filter((f) => f.endsWith('.html')).sort();
}

function cairoDate(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

/* تطبيع عربي للبحث — نفس القواعد بالحرف في assets/pwa.js (normAr).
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

function decodeEntities(text) {
  return String(text)
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&times;/g, '×')
    .replace(/&rarr;/g, '→')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ------------------------------------------------------- قراءة صفحات الموقع */

/**
 * صفحة مباراة: data-mid + startDate + البطولة + الفريقين باختصاراتهم.
 */
function parseMatchPage(html, file) {
  const mid = (html.match(/class="hero" data-mid="(\d+)"/) || [])[1];
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  let startDate = null;
  let compName = null;
  if (ld) {
    try {
      const data = JSON.parse(ld[1]);
      startDate = data.startDate || null;
      compName = data.organizer && data.organizer.name ? data.organizer.name : null;
    } catch (err) {
      warnings.push(`${file}: JSON-LD مش مقروء`);
    }
  }
  const slugMatch = html.match(/<a href="\.\.\/competition\/([a-z0-9-]+)\.html">/);
  const compSlug = slugMatch ? slugMatch[1] : null;

  const teams = [];
  const teamRe = /class="crest[^"]*" data-i="([A-Za-z0-9]+)"[\s\S]{0,400}?<span class="fn">([^<]+)<\/span>/g;
  let m;
  while ((m = teamRe.exec(html)) !== null) {
    teams.push({ a: m[1], n: decodeEntities(m[2]) });
  }

  if (!mid) return null;
  if (!startDate || Number.isNaN(Date.parse(startDate))) {
    warnings.push(`${file}: مفيش startDate`);
    return null;
  }
  if (!compSlug) {
    warnings.push(`${file}: مفيش slug للبطولة`);
    return null;
  }
  if (teams.length < 2) {
    warnings.push(`${file}: فرق ناقصة (${teams.length})`);
    return null;
  }
  return {
    i: mid,
    s: new Date(startDate).toISOString(),
    c: compSlug,
    cn: compName || compSlug,
    h: teams[0],
    w: teams[1]
  };
}

/**
 * صفحة بطولة: الاسم العربي + الفرق (اختصار + اسم).
 * الصفوف بتحط الشعار قبل الاسم أو بعده، فبنقرا الاتنين.
 */
function parseCompetitionPage(html, slug) {
  const nameMatch =
    html.match(/<div class="comp-hero-t">[\s\S]*?<h1>([^<]+)<\/h1>/) ||
    html.match(/<h1>([^<]+)<\/h1>/);
  const name = nameMatch ? decodeEntities(nameMatch[1]) : slug;

  const teams = new Map();
  const before = /class="crest[^"]*" data-i="([A-Za-z0-9]+)"[^>]*>[\s\S]{0,400}?<span class="tn">([^<]+)<\/span>/g;
  const after = /<span class="tn">([^<]+)<\/span><span class="crest[^"]*" data-i="([A-Za-z0-9]+)"/g;
  let m;
  while ((m = before.exec(html)) !== null) teams.set(m[1], decodeEntities(m[2]));
  while ((m = after.exec(html)) !== null) teams.set(m[2], decodeEntities(m[1]));

  return { s: slug, n: name, t: [...teams].map(([a, n]) => ({ a, n })).sort((x, y) => x.n.localeCompare(y.n, 'ar')) };
}

/* ------------------------------------------------------------------ البيانات */

function buildData() {
  const matchFiles = listDir('match');
  const compFiles = listDir('competition');

  const fixtures = new Map(); // date -> [match]
  const comps = new Map(); // slug -> comp
  const bySlug = new Map(); // slug -> Set(abbrev)

  for (const file of compFiles) {
    const slug = basename(file, '.html');
    const comp = parseCompetitionPage(read(join(ROOT, 'competition', file)), slug);
    comps.set(slug, comp);
    bySlug.set(slug, new Set(comp.t.map((t) => t.a)));
  }

  for (const file of matchFiles) {
    const parsed = parseMatchPage(read(join(ROOT, 'match', file)), `match/${file}`);
    if (!parsed) continue;
    const day = cairoDate(new Date(parsed.s));
    if (!fixtures.has(day)) fixtures.set(day, []);
    fixtures.get(day).push(parsed);

    // البطولة اللي ملهاش صفحة: نضيفها بالاسم اللي في صفحة المباراة
    if (!comps.has(parsed.c)) comps.set(parsed.c, { s: parsed.c, n: parsed.cn, t: [] });
    const set = bySlug.get(parsed.c) || new Set();
    bySlug.set(parsed.c, set);
    for (const team of [parsed.h, parsed.w]) {
      if (!set.has(team.a)) {
        set.add(team.a);
        comps.get(parsed.c).t.push(team);
      }
    }
  }

  for (const comp of comps.values()) {
    comp.t.sort((x, y) => x.n.localeCompare(y.n, 'ar'));
  }

  // مفاتيح البحث: الاسم مطبَّع مرة واحدة وقت البيلد، فالواجهة بتقارن مطبَّع بمطبَّع
  for (const comp of comps.values()) {
    comp.nc = normAr(comp.n);
    for (const team of comp.t) team.nt = normAr(team.n);
  }

  const dates = [...fixtures.keys()].sort();
  for (const day of dates) {
    fixtures.get(day).sort((x, y) => (x.s < y.s ? -1 : x.s > y.s ? 1 : 0));
  }

  return { fixtures, comps, dates };
}

/* ------------------------------------------------------------------ الحقن */

const BELL_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6"/><path d="M10.5 19a1.8 1.8 0 0 0 3 0"/></svg>';

const HEAD_BLOCK = `<!--pwa:head-->
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#0b6b45">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="الملعب">
<link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon-180.png">
<!--/pwa:head-->`;

const SCRIPT_BLOCK = `<!--pwa:scripts-->
<link rel="stylesheet" href="/assets/pwa.css">
<script src="/assets/pwa-config.js" defer></script>
<script src="/assets/pwa.js" defer></script>
<!--/pwa:scripts-->`;

const BELL_BLOCK = `<!--pwa:bell-->
<button type="button" class="pwa-bell" data-pwa-open hidden aria-label="متابعة إشعارات الأهداف">${BELL_SVG}<span>تابع</span></button>
<!--/pwa:bell-->`;

// نفس مكان الزر، لكن للتثبيت بس: بيتستخدم لما الإشعارات مقفولة من pwa.config.json
const INSTALL_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11"/><path d="M8 10l4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>';

const INSTALL_BLOCK = `<!--pwa:bell-->
<button type="button" class="pwa-bell" data-pwa-install hidden aria-label="ثبّت التطبيق">${INSTALL_SVG}<span>ثبّت</span></button>
<!--/pwa:bell-->`;

const FOOTER_LINK = `<a href="/follow.html">إشعارات الأهداف</a>`;

function injectPage(html, opts) {
  const notifications = !opts || opts.notifications !== false;
  if (html.includes('<!--pwa:head-->')) return html;
  let out = html;

  if (out.includes('<meta name="viewport"')) {
    out = out.replace(/(<meta name="viewport"[^>]*>)/, `$1\n${HEAD_BLOCK}`);
  } else {
    out = out.replace(/<\/head>/i, `${HEAD_BLOCK}\n</head>`);
  }

  out = out.replace(/<\/head>/i, `${SCRIPT_BLOCK}\n</head>`);

  // زر المتابعة في الهيدر: بعد آخر رابط في .nav (أو زر التثبيت لو الإشعارات مقفولة)
  const headerBlock = notifications ? BELL_BLOCK : INSTALL_BLOCK;
  const headerMatch = out.match(/<header class="hdr">[\s\S]*?<\/header>/);
  if (headerMatch) {
    const header = headerMatch[0];
    let patched;
    if (/<\/nav>/.test(header)) {
      patched = header.replace(/<\/nav>/, `</nav>\n${headerBlock}`);
    } else {
      patched = header.replace(/<\/div>\s*<\/header>/, `${headerBlock}\n</div></header>`);
    }
    out = out.replace(header, patched);
  } else {
    warnings.push('صفحة من غير <header class="hdr">: زر المتابعة مش اتحقن');
  }

  // رابط الصفحة في فوتر الموقع (صفحة الإشعارات مش بتتولد لو الإشعارات مقفولة)
  const footerMatch = notifications ? out.match(/<footer class="ftr">[\s\S]*?<\/footer>/) : null;
  if (footerMatch) {
    const footer = footerMatch[0];
    if (!footer.includes('/follow.html')) {
      out = out.replace(footer, footer.replace(/<\/nav>/, `${FOOTER_LINK}</nav>`));
    }
  }

  return out;
}

function followPage(indexHtml, siteUrl) {
  const main = `<main id="main">
<div class="wrap pwa-page">
  <p class="crumbs"><a href="/index.html">الرئيسية</a> / إشعارات الأهداف</p>

  <section class="pwa-card">
    <h1>إشعارات الأهداف</h1>
    <p class="pwa-note">اختار فريق أو بطولة، وهنبعتلك إشعار على كل هدف، من غير ما تنزّل أي تطبيق ومن غير APK. الموقع بيتثبت من المتصفح نفسه.</p>
    <div class="pwa-actions">
      <button type="button" class="btn" data-pwa-open>اختار الفرق والبطولات</button>
      <button type="button" class="btn" data-pwa-install hidden>ثبّت التطبيق</button>
    </div>
  </section>

  <section class="pwa-card">
    <p class="pwa-sum">اختياراتك</p>
    <p class="pwa-list-inline" id="pwa-picked">لسه مختارتش حاجة.</p>
  </section>

  <section class="pwa-card">
    <p class="pwa-sum">إزاي بتوصل؟</p>
    <p class="pwa-list-inline">الإشعار بيوصل من غير ما الموقع يكون مفتوح. على الآيفون الإشعارات مش بتشتغل غير بعد ما تضيف الموقع للشاشة الرئيسية: من سفاري دوس زر المشاركة ← «إضافة إلى الشاشة الرئيسية»، وبعدها افتح الموقع من الأيقونة وفعّل الإشعارات من هنا.</p>
  </section>
</div>
</main>`;

  let out = indexHtml
    .replace(/data-page="[^"]*"/, 'data-page="follow"')
    .replace(/<title>[\s\S]*?<\/title>/, '<title>إشعارات الأهداف | الملعب</title>')
    .replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${siteUrl}/follow.html"><meta name="robots" content="noindex, follow">`)
    .replace(/<main id="main">[\s\S]*?<\/main>/, main);

  out = out.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, `<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"إشعارات الأهداف","url":"${siteUrl}/follow.html","inLanguage":"ar"}</script>`);
  return out;
}

function offlinePage(indexHtml, siteUrl) {
  const main = `<main id="main">
<div class="wrap pwa-page">
  <section class="pwa-card">
    <h1>مفيش نت دلوقتي</h1>
    <p class="pwa-note">الصفحة دي محتاجة إنترنت عشان تجيب المواعيد والنتايج. أول ما الاتصال يرجع، حدّث الصفحة وهتلاقي كل حاجة زي ما هي.</p>
    <div class="pwa-actions"><a class="btn" href="/index.html">جرّب تاني</a></div>
  </section>
</div>
</main>`;
  return indexHtml
    .replace(/data-page="[^"]*"/, 'data-page="offline"')
    .replace(/<title>[\s\S]*?<\/title>/, '<title>مفيش نت | الملعب</title>')
    .replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${siteUrl}/offline.html"><meta name="robots" content="noindex, follow">`)
    .replace(/<main id="main">[\s\S]*?<\/main>/, main)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '');
}

const PRIVACY_BLOCK = `<!--pwa:privacy-->
<section class="prose" id="notifications">
  <h2>إشعارات الأهداف</h2>
  <p>لو فعّلت إشعارات الأهداف، بنخزّن على سيرفر الإشعارات: عنوان الاشتراك اللي المتصفح بيولّده، ومفاتيح التشفير الخاصة بالاشتراك، والفرق أو البطولات اللي اخترتها. مبنخزّنش اسم ولا رقم تليفون ولا بريد إلكتروني.</p>
  <p>اختياراتك كمان متخزنة على جهازك. تقدر توقف الإشعارات في أي وقت من صفحة «إشعارات الأهداف» أو من إعدادات المتصفح، وده بيمسح الاشتراك من السيرفر.</p>
</section>
<!--/pwa:privacy-->`;

/* -------------------------------------------------------------------- تشغيل */

function main() {
  const configPath = join(ROOT, 'pwa.config.json');
  const config = existsSync(configPath)
    ? JSON.parse(read(configPath))
    : { siteUrl: 'https://almalab.pages.dev', workerUrl: '', vapidPublicKey: '' };

  const siteUrl = String(config.siteUrl || 'https://almalab.pages.dev').replace(/\/+$/, '');
  const notifications = config.notifications !== false;
  const { fixtures, comps, dates } = buildData();

  // 1) بيانات الإشعارات
  const compsOut = { c: [...comps.values()].sort((a, b) => a.n.localeCompare(b.n, 'ar')) };
  writeJson('data/pwa/comps.json', compsOut);

  let matchCount = 0;
  for (const day of dates) {
    const rows = fixtures.get(day);
    matchCount += rows.length;
    writeJson(`data/pwa/fixtures/${day}.json`, { d: day, m: rows });
  }
  writeJson('data/pwa/index.json', { dates, updated: new Date().toISOString() });

  // 2) إعدادات العميل
  const cfgJs = `/* مولّد من pwa.config.json — متعدّلوش بإيدك */
self.ALMALAB_PWA = ${JSON.stringify(
    {
      siteUrl: siteUrl,
      workerUrl: config.workerUrl || '',
      vapidPublicKey: config.vapidPublicKey || '',
      brand: config.brand || 'الملعب',
      timezone: config.timezone || CAIRO_TZ
    },
    null,
    2
  )};
`;
  write('assets/pwa-config.js', cfgJs);

  // 3) الحقن في كل صفحة
  const pages = [...listDir('').filter((f) => f !== 'follow.html' && f !== 'offline.html')];
  for (const dir of ['match', 'competition', 'day']) {
    for (const f of listDir(dir)) pages.push(`${dir}/${f}`);
  }

  let patched = 0;
  for (const rel of pages) {
    const html = read(join(ROOT, rel));
    const out = injectPage(html, { notifications });
    if (out !== html) {
      if (write(rel, out)) patched += 1;
    }
  }

  // 4) صفحات المولّدة
  const indexHtml = read(join(ROOT, 'index.html'));
  if (notifications) write('follow.html', followPage(indexHtml, siteUrl));
  write('offline.html', offlinePage(indexHtml, siteUrl));

  // 5) سياسة الخصوصية (قسم الإشعارات بس لو الإشعارات شغالة)
  if (!notifications) {
    // مفيش إشعارات: مفيش قسم بيتكلم عنها
  } else if (existsSync(join(ROOT, 'privacy.html'))) {
    const priv = read(join(ROOT, 'privacy.html'));
    if (!priv.includes('<!--pwa:privacy-->')) {
      const idx = priv.lastIndexOf('</main>');
      if (idx > 0) {
        write('privacy.html', priv.slice(0, idx) + PRIVACY_BLOCK + '\n' + priv.slice(idx));
      }
    }
  } else {
    warnings.push('privacy.html مش موجود — قسم الإشعارات مش اتحقن');
  }

  const missingKey = !config.vapidPublicKey || !config.workerUrl;
  console.log(`[pwa] صفحات: ${pages.length} — اتحقنت: ${patched}`);
  console.log(`[pwa] الإشعارات: ${notifications ? 'شغالة' : 'مقفولة — زر تثبيت بس، من غير جرس ولا صفحة إشعارات'}`);
  console.log(`[pwa] مباريات: ${matchCount} على ${dates.length} يوم`);
  console.log(`[pwa] بطولات: ${compsOut.c.length}`);
  if (missingKey) {
    console.log('[pwa] تنبيه: workerUrl / vapidPublicKey فاضيين في pwa.config.json — الإشعارات مش هتشتغل غير بعد ما تملأهم.');
  }
  if (warnings.length) {
    console.log(`[pwa] تحذيرات (${warnings.length}):`);
    for (const w of warnings.slice(0, 20)) console.log('  - ' + w);
    if (warnings.length > 20) console.log(`  … و${warnings.length - 20} كمان`);
  }
  if (CHECK_ONLY) console.log('[pwa] --check: مفيش ملفات اتكتبت');
}

main();
