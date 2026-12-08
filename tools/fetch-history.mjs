// ============================================================================
// fetch-history — نتائج المباريات المنتهية فقط، لتكوين جداول البطولات
// ----------------------------------------------------------------------------
// بيقرأ كل يوم من --since لـ --until، وبيحتفظ بالمباريات المنتهية اللي ليها نتيجة.
// الملف الناتج data/history.json صغير: مش بيتبني منه صفحات، الجداول بس.
//   node tools/fetch-history.mjs --since 2026-07-15
// ============================================================================

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as provider from './providers/livescore.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TZ = 'Africa/Cairo';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const gapMs = Number(arg('gap', 220));
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const cairoDate = (d) => dayFmt.format(d);
const today = dayFmt.format(new Date());
const since = arg('since', '2026-07-15');
const until = arg('until', today);

const compsCfg = JSON.parse(await readFile(path.join(ROOT, 'data/competitions.json'), 'utf8'));
const comps = compsCfg.competitions || compsCfg;
const stageToComp = new Map();
for (const c of comps) for (const s of c.stages || []) stageToComp.set(String(s), c.slug);

const days = [];
for (let t = Date.parse(`${since}T00:00:00Z`); t <= Date.parse(`${until}T00:00:00Z`); t += 86400000) {
  days.push(new Date(t).toISOString().slice(0, 10));
}

const byId = new Map();
let failures = 0;
for (const day of days) {
  let stages = [];
  try {
    stages = await provider.fetchDay(day);
  } catch {
    failures += 1;
    continue;
  }
  for (const stage of stages) {
    const slug = stageToComp.get(String(stage.Sid));
    if (!slug) continue;
    for (const ev of stage.Events || []) {
      const m = provider.normalizeEvent(ev, stage);
      if (!m || m.state !== 'finished') continue;
      if (!m.score || m.score.home === null || m.score.away === null) continue;
      byId.set(String(m.id), {
        id: String(m.id),
        comp: slug,
        date: cairoDate(new Date(m.kickoff_utc)),
        home: { id: String(m.home.id), name: m.home.name },
        away: { id: String(m.away.id), name: m.away.name },
        score: { home: Number(m.score.home), away: Number(m.score.away) }
      });
    }
  }
  if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
}

// --merge يضيف على الملف الموجود بدل ما يستبدله
if (args.includes('--merge')) {
  try {
    const prev = JSON.parse(await readFile(path.join(ROOT, 'data/history.json'), 'utf8'));
    for (const m of prev.matches || []) if (!byId.has(String(m.id))) byId.set(String(m.id), m);
  } catch {
    /* مفيش ملف سابق */
  }
}

const matches = [...byId.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
await writeFile(
  path.join(ROOT, 'data/history.json'),
  JSON.stringify({ generated_at: new Date().toISOString(), since, until, count: matches.length, matches }, null, 1)
);
const perComp = {};
for (const m of matches) perComp[m.comp] = (perComp[m.comp] || 0) + 1;
console.log(`history: ${matches.length} finished matches, ${days.length} days (${since} → ${until}), failures ${failures}`);
for (const [k, v] of Object.entries(perComp).sort((a, b) => b[1] - a[1])) console.log(`  ${v.toString().padStart(4)}  ${k}`);
