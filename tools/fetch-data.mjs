// ============================================================================
// تحديث بيانات الموقع: يجلب المباريات من المزود ويكتب data/fixtures.json
// ----------------------------------------------------------------------------
// التشغيل:
//   node tools/fetch-data.mjs                 # 7 أيام للخلف و14 يومًا للأمام
//   node tools/fetch-data.mjs --days-ahead 21
//   node tools/fetch-data.mjs --provider livescore --out data/fixtures.json
//
// لا يوجد مفتاح API لهذا المزود. لو انتقلت لمزود يحتاج مفتاحًا، ضع المفتاح في
// متغيّر بيئة (مثال: FIXTURES_API_KEY) واقرأه داخل ملف المزود نفسه في
// tools/providers/، ولا تكتبه في أي ملف يُرفع للموقع.
// ============================================================================

import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TZ = 'Africa/Cairo';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

const daysBack = Number(arg('days-back', 7));
const daysAhead = Number(arg('days-ahead', 14));
const detailMax = Number(arg('detail-max', 400));
const detailGap = Number(arg('detail-gap', 250));
const detailsOff = String(arg('details', '1')) === '0';
const providerId = String(arg('provider', process.env.FIXTURES_PROVIDER || 'livescore'));
const outPath = path.resolve(ROOT, String(arg('out', 'data/fixtures.json')));

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const offsetFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, timeZoneName: 'longOffset' });

const cairoDate = (d) => dayFmt.format(d); // YYYY-MM-DD
const cairoTime = (d) => timeFmt.format(d); // HH:MM (24h)

function cairoOffset(d) {
  const part = offsetFmt.formatToParts(d).find((p) => p.type === 'timeZoneName');
  const m = part && /GMT([+-]\d{2}:\d{2})/.exec(part.value);
  return m ? m[1] : '+02:00';
}

function isoWithOffset(d) {
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(d).reduce((acc, p) => (acc[p.type] = p.value, acc), {});
  const hh = local.hour === '24' ? '00' : local.hour;
  return `${local.year}-${local.month}-${local.day}T${hh}:${local.minute}:${local.second}${cairoOffset(d)}`;
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const cfg = JSON.parse(await readFile(path.join(ROOT, 'data/competitions.json'), 'utf8'));
const teamsCfg = JSON.parse(await readFile(path.join(ROOT, 'data/teams-ar.json'), 'utf8')).teams || {};

const provider = await import(`./providers/${providerId}.mjs`);
const comps = cfg.competitions;
const stageToComp = new Map();
for (const c of comps) for (const s of c.stages) stageToComp.set(String(s), c);

const now = new Date();
const todayCairo = cairoDate(now);
const from = addDays(todayCairo, -daysBack);
const to = addDays(todayCairo, daysAhead);

// نطلب يومًا إضافيًا على كل طرف لأن المزود يجمّع بالتاريخ العالمي (UTC)
// والمباريات المتأخرة قد تقع في اليوم التالي بتوقيت القاهرة.
const utcDays = [];
for (let d = addDays(from, -1); d <= addDays(to, 1); d = addDays(d, 1)) utcDays.push(d);

// حارس وقت: لو المزود علّق، منقعدش نستنى ساعات. بعد ١٢ دقيقة بنطلع بفشل واضح.
let stageLabel = 'البداية';
const MAX_MINUTES = Number(arg('max-minutes', 12));
const watchdog = setTimeout(() => {
  console.error(`✗ توقف: التحديث عدّى ${MAX_MINUTES} دقيقة وهو واقف عند: ${stageLabel}`);
  process.exit(1);
}, MAX_MINUTES * 60 * 1000);

const seen = new Set();
const matches = [];
const compMarks = {};
let rawEvents = 0;
let requests = 0;
let failures = [];
const untranslated = new Set();

let dayFailsInRow = 0;
for (const day of utcDays) {
  let stages;
  stageLabel = `جلب يوم ${day}`;
  try {
    stages = await provider.fetchDay(day);
    requests++;
  } catch (err) {
    failures.push(`${day}: ${err.message}`);
    dayFailsInRow++;
    console.error(`  ! ${day}: ${err.message}`);
    // المزود مش بيرد خالص؟ بنطلع بسرعة بفشل واضح بدل ما نلف على ٢٠ يوم
    if (dayFailsInRow >= 3) {
      console.error(`✗ توقف: ٣ أيام ورا بعض فشلت — آخر خطأ: ${err.message}`);
      process.exit(1);
    }
    continue;
  }
  dayFailsInRow = 0;
  console.log(`  ${day}: ${stages.length} مرحلة`);
  for (const stage of stages) {
    const comp = stageToComp.get(String(stage.Sid));
    if (!comp) continue;
    for (const ev of stage.Events || []) {
      rawEvents++;
      const m = provider.normalizeEvent(ev, stage);
      if (!m || seen.has(m.id)) continue;
      const kickoff = new Date(m.kickoff_utc);
      const dateCairo = cairoDate(kickoff);
      if (dateCairo < from || dateCairo > to) continue;
      seen.add(m.id);

      const nameFor = (t) => {
        const entry = teamsCfg[t.id];
        const extra = { id: t.id, crest: t.crest || null, abbr: t.abbr || null };
        if (entry && entry.ar) return { ...extra, name: entry.ar, name_en: t.name, translated: true };
        untranslated.add(t.name);
        return { ...extra, name: t.name, name_en: t.name, translated: false };
      };

      // شعار البطولة يجي مع المرحلة عند المزود؛ نحتفظ بأول واحد لكل بطولة
      if (m.comp_mark && !compMarks[comp.slug]) compMarks[comp.slug] = { badge: m.comp_mark };

      matches.push({
        id: m.id,
        comp: comp.slug,
        stage_name: m.stage_name,
        round: m.round,
        date: dateCairo,
        kickoff_utc: m.kickoff_utc,
        kickoff_cairo: isoWithOffset(kickoff),
        time_cairo: cairoTime(kickoff),
        state: m.state,
        status_raw: m.status_raw,
        minute: m.minute,
        home: nameFor(m.home),
        away: nameFor(m.away),
        score: m.score,
        ht: m.ht,
        pen: m.penalties ? m.pen : null,
        coverage: m.coverage,
        broadcaster_ar: comp.broadcaster_ar || null,
        broadcaster_en: comp.broadcaster_en || null
      });
    }
  }
  await new Promise((r) => setTimeout(r, 300)); // نأخذ الأمر بهدوء مع واجهة غير رسمية
}

matches.sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc) || a.id.localeCompare(b.id));

// ----------------------------------------------------------------------------
// تفاصيل المباريات: تشكيل، أحداث، إحصائيات، معلومات الملعب
// ----------------------------------------------------------------------------
// السياسة: المباراة المنتهية تُحفظ مرة واحدة ولا تُعاد قراءتها (بياناتها ثابتة)،
// والمباريات القريبة من اليوم تُحدَّث في كل مرة، والباقي يُجلب مرة واحدة للتاريخ.
// بعد التعديل: مفيش جلب لتفاصيل أي مباراة بره نافذة اليوم (افتراضيًا يوم قبل ويوم
// بعد)، والمباراة اللي ملفها مكتمل مش بتتعاد — الشغل بقى على اللي اتغير بس.
// كل ملف في data/match-details/{id}.json، ولو فشل نداء المباراة يتخطاها ولا يوقف البقية.
const detailsDir = path.join(ROOT, 'data/match-details');
await mkdir(detailsDir, { recursive: true });

const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
const detailPath = (id) => path.join(detailsDir, `${id}.json`);
const detailExists = (id) => existsSync(detailPath(id));
// Git checkout mtime is not the time we fetched the match.
const savedDetail = (id) => {
  try { return JSON.parse(readFileSync(detailPath(id), 'utf8')); }
  catch { return null; }
};
const completeXI = (d) => d?.lineups?.status === 'confirmed' && ['home', 'away'].every(side =>
  d.lineups.teams?.find(t => t.side === side)?.starters?.length === 11);
// ملفات قديمة اتكتبت قبل ما الأحداث تحتفظ بمعرّف اللاعب، فقاموس الأسماء مش قادر يطابقها.
// نعيد قراءتها مرة واحدة لحد ما الأحداث تبقى بمعرّفات.
const missingIncidentIds = (d) => Array.isArray(d?.incidents) &&
  d.incidents.some((e) => e && e.player && typeof e.player === 'object' && !e.player.id);
const backfillLeagues = new Set(['egyptian-premier-league', 'saudi-pro-league', 'premier-league', 'laliga', 'serie-a', 'bundesliga', 'ligue-1']);
const backfillMax = Math.min(24, Math.max(0, Number(arg('lineup-backfill-max', 0)) || 0));

const detailWindowDays = Number(arg('detail-window-days', 1));

let detailWanted = [];
if (!detailsOff) {
  const priority = (m) => {
    if (m.state === 'live') return 0;
    const d = Math.abs(dayDiff(m.date, todayCairo));
    if (d === 0) return 1;
    if (d <= 2) return 2;
    return 3;
  };
  detailWanted = matches
    .filter((m) => {
      if (m.state === 'live') return true; // شغالة دلوقتي: النتيجة والأحداث بتتغير
      if (Math.abs(dayDiff(m.date, todayCairo)) > detailWindowDays) return false;
      const previous = savedDetail(m.id);
      const written = Date.parse(previous?.fetched_at || '');
      if (!Number.isFinite(written)) return true; // مفيش ملف: نجيبه
      const kick = Date.parse(m.kickoff_utc);
      if (m.state === 'finished') {
        // قراءة واحدة بعد صافرة النهاية. لو الملف اتكتب قبل كده، نعيدها مرة.
        return !completeXI(previous) || missingIncidentIds(previous) || written < kick + 2 * 3600 * 1000;
      }
      // لسه ما بدأتش: قراءة واحدة عند الدخول للنافذة، وواحدة في ساعة التشكيلات.
      const lineupsFrom = kick - 90 * 60 * 1000;
      return written < lineupsFrom && Date.now() >= lineupsFrom;
    })
    .sort((a, b) => priority(a) - priority(b) || a.kickoff_utc.localeCompare(b.kickoff_utc))
    .slice(0, detailMax);
}

let detailOk = 0;
let detailFail = 0;
let detailFailsInRow = 0;
for (const m of detailWanted) {
  let detail = null;
  stageLabel = `تفاصيل المباراة ${m.id}`;
  try {
    detail = await provider.fetchMatchDetail(m.id, { gapMs: detailGap });
  } catch (err) {
    detail = null;
  }
  const useful = detail && (detail.lineups || detail.incidents || detail.statistics || detail.info || detail.previous_lineups);
  if (!useful) {
    detailFail++;
    detailFailsInRow++;
    // ٨ نداءات ورا بعض من غير نتيجة = المزود واقع. منكملش لآخر الليل.
    if (detailFailsInRow >= 8) {
      failures.push('تفاصيل المباريات: ٨ نداءات ورا بعض من غير نتيجة — وقفنا');
      console.error('✗ وقفنا جلب التفاصيل: ٨ نداءات ورا بعض من غير نتيجة');
      break;
    }
    continue;
  }
  detailFailsInRow = 0;
  // Don't replace a captured XI with an empty or partial response.
  if (detailExists(m.id)) {
    try {
      const old = JSON.parse(await readFile(detailPath(m.id), 'utf8'));
      if (completeXI(old) && !completeXI(detail)) detail.lineups = old.lineups;
      for (const key of ['lineups', 'incidents', 'statistics', 'info', 'previous_lineups']) {
        if (!detail[key] && old[key]) detail[key] = old[key];
      }
    } catch {}
  }
  await writeFile(detailPath(m.id), JSON.stringify(detail, null, 1), 'utf8');
  detailOk++;
}

// Historical pass: only missing final XIs in the selected leagues. A completed
// XI is never requested again by this pass. Previously rendered files are kept.
if (backfillMax && provider.fetchFinalLineups) {
  const candidates = matches.filter(m => m.state === 'finished' && backfillLeagues.has(m.comp) &&
    dayDiff(m.date, todayCairo) >= -13 && dayDiff(m.date, todayCairo) <= 0 && !completeXI(savedDetail(m.id)))
    .sort((a, b) => b.date.localeCompare(a.date) || String(a.id).localeCompare(String(b.id)));
  let stored = 0, missing = 0, attempted = 0;
  for (const m of candidates.slice(0, backfillMax)) {
    stageLabel = `historical XI ${m.id}`;
    try {
      attempted++;
      const lineups = await provider.fetchFinalLineups(m.id);
      if (!completeXI({lineups})) { missing++; continue; }
      const old = savedDetail(m.id);
      await writeFile(detailPath(m.id), JSON.stringify({...old, id: String(m.id),
        fetched_at: old?.fetched_at || new Date().toISOString(), lineups}, null, 1), 'utf8');
      stored++;
    } catch (e) {
      console.warn(`::warning::Historical lineup backfill paused at ${m.id}: ${e.message}`);
      break;
    }
  }
  console.log(`lineup-backfill eligible=${candidates.length} attempted=${attempted} stored=${stored} upstream_incomplete=${missing} remaining=${candidates.length-stored}`);
}

const perComp = {};
for (const m of matches) perComp[m.comp] = (perComp[m.comp] || 0) + 1;

const out = {
  generated_at: now.toISOString(),
  generated_at_cairo: isoWithOffset(now),
  provider: {
    id: provider.meta.id,
    label: provider.meta.label,
    needs_key: provider.meta.needs_key,
    documented_limits: provider.meta.documented_limits,
    notes_ar: provider.meta.notes_ar
  },
  window: { from, to, today: todayCairo, days_back: daysBack, days_ahead: daysAhead },
  site: cfg.site,
  competitions: comps,
  comp_marks: compMarks,
  matches,
  stats: {
    requests,
    utc_days_requested: utcDays.length,
    raw_events_scanned: rawEvents,
    matches_kept: matches.length,
    per_competition: perComp,
    teams_with_crest: matches.reduce((n, m) => n + (m.home.crest ? 1 : 0) + (m.away.crest ? 1 : 0), 0),
    teams_without_crest: matches.reduce((n, m) => n + (m.home.crest ? 0 : 1) + (m.away.crest ? 0 : 1), 0),
    coverage_reduced: matches.filter((m) => Number(m.coverage) >= 2).length,
    details_fetched: detailOk,
    details_failed: detailFail,
    details_stored: matches.filter((m) => detailExists(m.id)).length,
    untranslated_team_names: [...untranslated].sort()
  }
};

await mkdir(path.dirname(outPath), { recursive: true });
await writeFile(outPath, JSON.stringify(out, null, 1), 'utf8');

console.log(`provider: ${provider.meta.id}`);
console.log(`window:   ${from} → ${to} (today ${todayCairo}, ${TZ})`);
console.log(`requests: ${requests}/${utcDays.length} ok${failures.length ? `, ${failures.length} failed` : ''}`);
if (failures.length) for (const f of failures) console.log(`  ! ${f}`);
console.log(`matches:  ${matches.length} (scanned ${rawEvents} raw events)`);
console.log(`crests:   ${out.stats.teams_with_crest} team rows with a crest, ${out.stats.teams_without_crest} without`);
console.log(`details:  ${detailOk} fetched (${detailFail} failed), ${out.stats.details_stored} stored, ${matches.filter((m) => Number(m.coverage) >= 2).length} reduced-coverage matches`);
console.log('per competition:');
for (const c of comps) console.log(`  ${String(perComp[c.slug] || 0).padStart(3)}  ${c.name_ar}`);
if (untranslated.size) console.log(`teams without Arabic name: ${untranslated.size} → ${[...untranslated].slice(0, 12).join(', ')}${untranslated.size > 12 ? ' …' : ''}`);
clearTimeout(watchdog);
console.log(`wrote ${path.relative(ROOT, outPath)}`);
if (!matches.length) {
  console.error('✗ فشل: مفيش ولا مباراة في النافذة — البيانات مش صالحة');
  process.exit(1);
}
if (failures.length) {
  console.error(`✗ خلص بمشاكل: ${failures.length} — الملف اتكتب، بس راجع اللوج`);
  process.exit(1);
}
