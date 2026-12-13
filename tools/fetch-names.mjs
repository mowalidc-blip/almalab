// ============================================================================
// أسماء اللاعبين بالعربي من ويكيبيديا العربية (CC BY-SA).
// ----------------------------------------------------------------------------
// لكل نادي بنقرا صفحته، بنطلّع قالب التشكيلة، وبنحوّل اسم اللاعب الإنجليزي
// (اللي جاي من مزوّد البيانات) للعربي عن طريق langlinks: صفحة اللاعب العربي
// بتوصل بصفحته الإنجليزي، فالاسم الإنجليزي هو مفتاح الربط.
//
// القواعد المتّفق عليها:
//   • الاسم العربي بيتاخد مهما كان تاريخ الصفحة — الاسم ما بيتغيرش لما اللاعب ينتقل.
//   • الرقم والمركز بيتاخدوا بس لو الصفحة محدّثة (<= 120 يوم)، ومكتوب معاهم
//     تاريخ الصفحة والمصدر عشان الصفحة تعرضهم.
//   • اللاعب اللي مش في القالب ما بيتخترعش له اسم: بيفضل لاتيني.
// ============================================================================
import { writeFile, mkdir, rename } from 'node:fs/promises';

const UA = 'almalab-build/1.0 (squad names; contact via site)';
const OUT = 'data/names-ar.json';
const FRESH_DAYS = 120;

// النادي -> عنوان صفحته على ويكيبيديا العربية
const CLUBS = {
  'Al Ahly': 'النادي الأهلي (مصر)',
  'Liverpool': 'نادي ليفربول'
};

const AR_MONTHS = { يناير: 0, فبراير: 1, مارس: 2, ابريل: 3, أبريل: 3, مايو: 4, يونيو: 5, يوليو: 6, اغسطس: 7, أغسطس: 7, سبتمبر: 8, اكتوبر: 9, أكتوبر: 9, نوفمبر: 10, ديسمبر: 11 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PACE_MS = 1500;
let nextRequestAt = 0;

function retryAfter(value) {
  if (!value) return 0;
  return /^\d+$/.test(value) ? Number(value) * 1000 : Math.max(0, Date.parse(value) - Date.now()) || 0;
}

async function api(params) {
  const url = 'https://ar.wikipedia.org/w/api.php?' + new URLSearchParams({format: 'json', formatversion: '2', maxlag: '5', ...params});
  for (let attempt = 0; attempt < 5; attempt++) {
    await sleep(Math.max(0, nextRequestAt - Date.now()));
    const r = await fetch(url, {headers: {'User-Agent': UA, Accept: 'application/json'}, signal: AbortSignal.timeout(20000)});
    nextRequestAt = Date.now() + PACE_MS;
    let data;
    if (r.ok) data = await r.json();
    if (r.status === 429 || r.status === 503 || data?.error?.code === 'maxlag' || data?.error?.code === 'ratelimited') {
      const wait = Math.max(retryAfter(r.headers.get('retry-after')), PACE_MS * 2 ** attempt);
      console.warn(`Wikipedia throttled (${data?.error?.code || r.status}); retry delay ${wait}ms`);
      if (wait > 120000 || attempt === 4) throw new Error('Wikipedia throttled; keeping previous cache');
      nextRequestAt = Date.now() + wait;
      continue;
    }
    if (!r.ok || data?.error) throw new Error(`Wikipedia ${data?.error?.code || r.status}`);
    return data;
  }
}

// قالبان مختلفان: {{تشكيلة لاعب|الرقم=|مركز=|اسم=[[..]]}} و{{لاعب تشكيلة كرة قدم|no=|pos=|name=[[..]]}}
function parseSquad(wikitext) {
  const players = [];
  const re1 = /\{\{تشكيلة لاعب\s*\|/g;
  const re2 = /\{\{لاعب تشكيلة كرة قدم\s*\|/g;
  const grab = (body, keys) => {
    const out = {};
    const parts = [];
    let last = 0, templates = 0, links = 0;
    for (let i = 0; i < body.length; i++) {
      const pair = body.slice(i, i + 2);
      if (pair === '{{') { templates++; i++; }
      else if (pair === '}}') { templates--; i++; }
      else if (pair === '[[') { links++; i++; }
      else if (pair === ']]') { links--; i++; }
      else if (body[i] === '|' && !templates && !links) { parts.push(body.slice(last, i)); last = i + 1; }
    }
    parts.push(body.slice(last));
    for (const part of parts) {
      const m = part.match(/^\s*([^=]+?)\s*=\s*(.*)$/s);
      if (!m) continue;
      for (const [canon, names] of Object.entries(keys)) if (names.includes(m[1].trim())) out[canon] = m[2].trim();
    }
    return out;
  };
  const K1 = { no: ['الرقم'], pos: ['مركز'], name: ['اسم'], nat: ['دولة'] };
  const K2 = { no: ['no'], pos: ['pos'], name: ['name'], nat: ['nat'] };
  for (const [re, keys] of [[re1, K1], [re2, K2]]) {
    let m;
    while ((m = re.exec(wikitext))) {
      const start = re.lastIndex;
      let depth = 1, end = start;
      for (; end < wikitext.length - 1; end++) {
        const pair = wikitext.slice(end, end + 2);
        if (pair === '{{') { depth++; end++; }
        else if (pair === '}}') { if (--depth === 0) break; end++; }
      }
      if (depth) throw new Error('Unbalanced Wikipedia squad row');
      const f = grab(wikitext.slice(start, end), keys);
      re.lastIndex = end + 2;
      const link = (f.name || '').match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
      const ar = link ? (link[2] || link[1]).trim() : (f.name || '').replace(/\{\{بدون لف\|([^}]+)\}\}/g, '$1').trim();
      if (!ar) continue;
      players.push({ ar, article: link ? link[1].trim() : null, no: f.no || null, pos: f.pos || null, nat: f.nat || null });
    }
  }
  return players;
}

function parseUpdated(wikitext) {
  // {{آخر تحديث|3 يوليو 2025}} أو «آخر تحديث كان بتاريخ 10 ديسمبر 2026.»
  let m = wikitext.match(/\{\{آخر تحديث\|([^}]*)\}\}/);
  let raw = m ? m[1].trim() : null;
  if (!raw) {
    m = wikitext.match(/آخر تحديث[^.]{0,40}?(\d{1,2})\s+([^\s\d]+)\s+(\d{4})/);
    if (m) raw = `${m[1]} ${m[2]} ${m[3]}`;
  }
  if (!raw) return null;
  const d = raw.match(/(\d{1,2})\s+([^\s\d]+)\s+(\d{4})/);
  if (!d) return null;
  const mon = AR_MONTHS[d[2]];
  if (mon === undefined) return null;
  return new Date(Date.UTC(Number(d[3]), mon, Number(d[1]))).toISOString().slice(0, 10);
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function main() {
  const out = { generated_at: new Date().toISOString(), source: 'ar.wikipedia.org (CC BY-SA 4.0)', clubs: {} };
  for (const [club, page] of Object.entries(CLUBS)) {
    const res = await api({ action: 'parse', page, prop: 'wikitext', redirects: '1' });
    const wt = res?.parse?.wikitext;
    if (!wt) throw new Error(`Missing Wikipedia squad source for ${club}; keeping previous cache`);
    const players = parseSquad(wt);
    const updated = parseUpdated(wt);
    const fresh = updated ? (Date.now() - Date.parse(updated)) / 86400000 <= FRESH_DAYS : false;

    // langlinks للربط: مقالة اللاعب العربي -> عنوان مقاله الإنجليزي
    if (!players.length) throw new Error(`No squad rows parsed for ${club}; keeping previous cache`);
    const titles = [...new Set(players.map((p) => p.article).filter(Boolean))];
    const links = Object.create(null);
    for (let i = 0; i < titles.length; i += 40) {
      const batch = titles.slice(i, i + 40);
      const toFinal = Object.create(null);
      const byTitle = Object.create(null);
      let continuation = {};
      const seenContinuations = new Set();
      do {
        const r = await api({ action: 'query', prop: 'langlinks', lllang: 'en', lllimit: 'max', titles: batch.join('|'), redirects: '1', ...continuation });
        for (const n of [...(r.query?.normalized || []), ...(r.query?.redirects || [])]) toFinal[n.from] = n.to;
        for (const pg of r.query?.pages || []) {
          const en = pg.langlinks?.find((link) => link.lang === 'en')?.title;
          if (en) byTitle[pg.title] = en;
        }
        continuation = r.continue || null;
        if (continuation) {
          const token = JSON.stringify(continuation);
          if (seenContinuations.has(token)) throw new Error('Repeated Wikipedia continuation; keeping previous cache');
          seenContinuations.add(token);
        }
      } while (continuation);
      for (const t of batch) {
        let final = t;
        for (let hop = 0; toFinal[final] && hop < 10; hop++) final = toFinal[final];
        if (byTitle[final]) links[t] = byTitle[final];
      }
    }

    const map = Object.create(null);
    for (const p of players) {
      const en = p.article ? links[p.article] : null;
      if (!en) continue;                      // مفيش ربط: الاسم يفضل لاتيني
      const key = norm(en.replace(/\s+\([^)]*\)$/, ''));
      if (!key) continue;
      map[key] = {
        ar: p.ar,
        no: fresh ? p.no : null,              // الرقم والمركز من صفحة حديثة بس
        pos: fresh ? p.pos : null,
        nat: p.nat || null,
        page,
        updated
      };
    }
    const mapped = Object.keys(map).length;
    out.clubs[club] = { page, updated, fresh, players: players.length, mapped, coverage_percent: Math.round(mapped * 10000 / players.length) / 100, names: map };
    console.log(`${club}: ${players.length} players, ${Object.keys(map).length} mapped, page updated ${updated || 'unknown'}${fresh ? '' : ' (stale: names only)'}`);
  }
  await mkdir('data', { recursive: true });
  const tmp = `${OUT}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(out, null, 1) + '\n', 'utf8');
  await rename(tmp, OUT);
  console.log('wrote', OUT);
}

main().catch((e) => { console.error(e); process.exit(1); });
