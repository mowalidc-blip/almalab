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
import { writeFile, mkdir, readFile } from 'node:fs/promises';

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

// سياسة ويكيبيديا: طلبات مسلسلة بـUser-Agent واضح. أي 429 بيتستنى ويتكرر،
// وإلا الطلبات بتضيع في صمت والتغطية تطلع ناقصة من غير سبب ظاهر.
async function api(params, tries = 5) {
  const u = 'https://ar.wikipedia.org/w/api.php?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  for (let i = 0; i < tries; i++) {
    const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
    if (r.status === 429 || r.status === 503) {
      const wait = Number(r.headers.get('retry-after') || 0) * 1000 || (800 * (i + 1));
      console.warn('throttled', r.status, 'waiting', wait);
      await sleep(wait);
      continue;
    }
    if (!r.ok) throw new Error('wikipedia ' + r.status);
    const j = await r.json();
    await sleep(250);
    return j;
  }
  throw new Error('wikipedia throttled after ' + tries + ' tries');
}

// قالبان مختلفان: {{تشكيلة لاعب|الرقم=|مركز=|اسم=[[..]]}} و{{لاعب تشكيلة كرة قدم|no=|pos=|name=[[..]]}}
function parseSquad(wikitext) {
  const players = [];
  const re1 = /\{\{تشكيلة لاعب\s*\|([^}]*)\}\}/g;
  const re2 = /\{\{لاعب تشكيلة كرة قدم\s*\|([^}]*)\}\}/g;
  const grab = (body, keys) => {
    const out = {};
    for (const part of body.split('|')) {
      const m = part.match(/^\s*([^=]+?)\s*=\s*(.*)$/s);
      if (!m) continue;
      const k = m[1].trim();
      const v = m[2].trim();
      for (const [canon, names] of Object.entries(keys)) if (names.includes(k)) out[canon] = v;
    }
    return out;
  };
  const K1 = { no: ['الرقم'], pos: ['مركز'], name: ['اسم'], nat: ['دولة'] };
  const K2 = { no: ['no'], pos: ['pos'], name: ['name'], nat: ['nat'] };
  for (const [re, keys] of [[re1, K1], [re2, K2]]) {
    let m;
    while ((m = re.exec(wikitext))) {
      const f = grab(m[1], keys);
      const link = (f.name || '').match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
      const ar = link ? (link[2] || link[1]).trim() : (f.name || '').trim();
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
    const res = await api({ action: 'parse', page, prop: 'wikitext' });
    const wt = res?.parse?.wikitext;
    if (!wt) { out.clubs[club] = { page, error: 'missing' }; continue; }
    const players = parseSquad(wt);
    const updated = parseUpdated(wt);
    const fresh = updated ? (Date.now() - Date.parse(updated)) / 86400000 <= FRESH_DAYS : false;

    // langlinks للربط: مقالة اللاعب العربي -> عنوان مقاله الإنجليزي
    const titles = players.map((p) => p.article).filter(Boolean);
    const links = {};
    for (let i = 0; i < titles.length; i += 40) {
      const batch = titles.slice(i, i + 40);
      const r = await api({ action: 'query', prop: 'langlinks', lllang: 'en', titles: batch.join('|'), redirects: '1' });
      // الـAPI بيرجّع العناوين بعد التطبيع والتحويل، فبنفكّ السلسلة عشان نربط
      // العنوان اللي طلبناه بالعنوان اللي رجع فعلاً.
      const toFinal = {};
      for (const n of r?.query?.normalized || []) toFinal[n.from] = n.to;
      for (const rd of r?.query?.redirects || []) toFinal[rd.from] = rd.to;
      const finalTitle = (t) => { let x = t, guard = 0; while (toFinal[x] && guard++ < 5) x = toFinal[x]; return x; };
      const byTitle = {};
      for (const pg of r?.query?.pages || []) byTitle[pg.title] = pg;
      for (const t of batch) {
        const pg = byTitle[finalTitle(t)];
        const en = pg?.langlinks?.[0]?.title;
        if (en) links[t] = en;
      }
    }

    const map = {};
    for (const p of players) {
      const en = p.article ? links[p.article] : null;
      if (!en) continue;                      // مفيش ربط: الاسم يفضل لاتيني
      map[norm(en)] = {
        ar: p.ar,
        no: fresh ? p.no : null,              // الرقم والمركز من صفحة حديثة بس
        pos: fresh ? p.pos : null,
        nat: p.nat || null,
        page,
        updated
      };
    }
    out.clubs[club] = { page, updated, fresh, players: players.length, mapped: Object.keys(map).length, names: map };
    console.log(`${club}: ${players.length} players, ${Object.keys(map).length} mapped, page updated ${updated || 'unknown'}${fresh ? '' : ' (stale: names only)'}`);
  }
  await mkdir('data', { recursive: true });
  await writeFile(OUT, JSON.stringify(out, null, 1), 'utf8');
  console.log('wrote', OUT);
}

main().catch((e) => { console.error(e); process.exit(1); });
