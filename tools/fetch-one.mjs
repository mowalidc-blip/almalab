// أداة تطوير: جلب تفاصيل مباريات محددة (للمعاينة والاختبار)
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as provider from '../tools/providers/livescore.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ids = process.argv.slice(2);
for (const id of ids) {
  const d = await provider.fetchMatchDetail(id, { gapMs: 200 });
  const out = path.join(ROOT, 'data/match-details', `${id}.json`);
  await writeFile(out, JSON.stringify(d, null, 1), 'utf8');
  console.log(id, 'lineups', d.lineups && d.lineups.status, 'incidents', (d.incidents || []).length,
    'stats', d.statistics ? 'yes' : 'no', 'prev', d.previous_lineups ? 'yes' : 'no');
}
