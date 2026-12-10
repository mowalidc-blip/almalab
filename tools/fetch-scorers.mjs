// ============================================================================
// تنزيل أحداث كل مباراة منتهية وتخزينها في data/incidents/{id}.json
// ----------------------------------------------------------------------------
// بيشتغل مرة واحدة كـ backfill وبعد كده بيجيب بس المباريات الجديدة. الملفات
// صغيرة (أقل من 5 كيلوبايت) وثابتة بعد ما المباراة تخلص، فالتخزين آمن.
// ============================================================================
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://prod-cdn-public-api.lsmedia1.com/v1/api/app';
const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
const OUT = path.join(ROOT, 'data', 'incidents');
const CONCURRENCY = 6;
const DELAY_MS = 120;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = async (p, fallback) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { return fallback; } };

const history = await readJson(path.join(ROOT, 'data', 'history.json'), { matches: [] });
const fixtures = await readJson(path.join(ROOT, 'data', 'fixtures.json'), { matches: [] });
const wanted = new Map();
for (const m of history.matches || []) if (m.id && m.score && m.score.home !== null) wanted.set(String(m.id), m);
for (const m of fixtures.matches || []) if (m.id && m.state === 'finished' && m.score && m.score.home !== null) wanted.set(String(m.id), m);

await mkdir(OUT, { recursive: true });
const have = new Set((await readdir(OUT)).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')));
const todo = [...wanted.keys()].filter((id) => !have.has(id));
console.log(`fetch-scorers: ${wanted.size} finished matches, ${have.size} cached, ${todo.length} to fetch`);

let done = 0, failed = 0;
const queue = todo.slice();
async function worker() {
  while (queue.length) {
    const id = queue.shift();
    const url = `${API}/incidents/soccer/${id}?countryCode=EG&locale=ar`;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'almalab-build/1.0' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const doc = await res.json();
      await writeFile(path.join(OUT, `${id}.json`), JSON.stringify(doc));
      done += 1;
    } catch (e) {
      failed += 1;
      console.error(`  ${id}: ${e.message}`);
    }
    await sleep(DELAY_MS);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
console.log(`fetch-scorers: fetched ${done}, failed ${failed}, cached total ${have.size + done}`);
