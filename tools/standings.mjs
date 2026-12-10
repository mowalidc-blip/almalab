// ============================================================================
// standings — جداول البطولات محسوبة من نتائج المباريات المنتهية فقط
// ----------------------------------------------------------------------------
// القواعد: 3 نقاط للفوز، نقطة للتعادل، الترتيب: النقاط ثم فارق الأهداف ثم
// الأهداف المسجلة ثم الاسم. مفيش مواجهات مباشرة (head-to-head) — مش منفذة.
//
// شرط العرض: لو فريق لعب أقل من نصف مباريات أكتر فريق لعبًا في البطولة،
// الجدول ناقص ومش بنعرضه خالص. لا جدول غلط أحسن من مفيش جدول.
//
// آخر 5: آخر خمس نتائج للفريق في البطولة بترتيب زمني (القديم أولًا)،
// ف/ت/خ. بتتحسب من نفس المباريات المنتهية، مش من مصدر خارجي.
// ============================================================================

export function computeStandings(matches, compSlug) {
  const rows = new Map();
  const get = (team) => {
    const id = String(team.id);
    if (!rows.has(id)) {
      rows.set(id, { id, name: team.name, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, results: [] });
    }
    const r = rows.get(id);
    if (team.name && team.name.length > r.name.length) r.name = team.name;
    return r;
  };

  for (const m of matches) {
    if (m.comp !== compSlug) continue;
    if (m.state && m.state !== 'finished') continue;
    const s = m.score || {};
    if (s.home === null || s.home === undefined || s.away === null || s.away === undefined) continue;
    const gh = Number(s.home);
    const ga = Number(s.away);
    if (!Number.isFinite(gh) || !Number.isFinite(ga)) continue;
    const home = get(m.home);
    const away = get(m.away);
    // history.json بيحمل تاريخ يومي (date) من غير وقت، والـ fixtures بيحمل kickoff_utc
    const ko = String(m.date || m.kickoff_utc || '');
    home.p += 1; away.p += 1;
    home.gf += gh; home.ga += ga;
    away.gf += ga; away.ga += gh;
    if (gh > ga) { home.w += 1; away.l += 1; home.results.push({ ko, res: 'w' }); away.results.push({ ko, res: 'l' }); }
    else if (gh < ga) { away.w += 1; home.l += 1; away.results.push({ ko, res: 'w' }); home.results.push({ ko, res: 'l' }); }
    else { home.d += 1; away.d += 1; home.results.push({ ko, res: 'd' }); away.results.push({ ko, res: 'd' }); }
  }

  const list = [...rows.values()].map((r) => {
    const form = r.results
      .slice()
      .sort((a, b) => String(a.ko).localeCompare(String(b.ko)))
      .slice(-5)
      .map((x) => x.res);
    const { results, ...rest } = r;
    return { ...rest, gd: r.gf - r.ga, pts: r.w * 3 + r.d, form };
  });
  if (!list.length) return { ok: false, reason: 'no-matches', rows: [], maxPlayed: 0, minPlayed: 0 };

  const maxPlayed = Math.max(...list.map((r) => r.p));
  const minPlayed = Math.min(...list.map((r) => r.p));
  if (maxPlayed === 0) return { ok: false, reason: 'no-matches', rows: [], maxPlayed, minPlayed };
  if (minPlayed * 2 < maxPlayed) {
    return { ok: false, reason: 'partial', rows: [], maxPlayed, minPlayed, teams: list.length };
  }

  list.sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || String(a.name).localeCompare(String(b.name), 'ar'));
  list.forEach((r, i) => { r.pos = i + 1; });
  return { ok: true, reason: 'ok', rows: list, maxPlayed, minPlayed, teams: list.length };
}

const FORM_AR = { w: 'ف', d: 'ت', l: 'خ' };
const FORM_TITLE = { w: 'فوز', d: 'تعادل', l: 'خسارة' };

// opts: { limit, crestOf(id) -> html, hrefOf(id) -> url, note (bool) }
export function renderStandings(table, esc, opts = {}) {
  if (!table.ok || !table.rows.length) return '';
  const limit = Number(opts.limit) || 0;
  const rows = limit ? table.rows.slice(0, limit) : table.rows;
  // أعمدة الأهداف (له/عليه) بتظهر بس في جدول البطولة الكامل من 720px وطالع.
  const withGoals = opts.goals === true;
  const crestOf = typeof opts.crestOf === 'function' ? opts.crestOf : () => '';
  const hrefOf = typeof opts.hrefOf === 'function' ? opts.hrefOf : () => '';

  const head = `<thead><tr>
<th scope="col" class="stb-pos">#</th>
<th scope="col" class="stb-team">الفريق</th>
<th scope="col" title="لعب">ل</th>
<th scope="col" title="فاز">ف</th>
<th scope="col" title="تعادل">ت</th>
<th scope="col" title="خسر">خ</th>
${withGoals ? `<th scope="col" class="stb-goals" title="أهداف له">له</th><th scope="col" class="stb-goals" title="أهداف عليه">عليه</th>` : ''}
<th scope="col" class="stb-gd" title="فارق الأهداف">+/-</th>
<th scope="col" class="stb-pts" title="النقاط">نقاط</th>
<th scope="col" class="stb-form">آخر 5</th>
</tr></thead>`;

  const body = rows
    .map((r) => {
      const name = esc(r.name);
      const href = hrefOf(r.id);
      const nm = href ? `<a class="stb-nm" href="${esc(href)}">${name}</a>` : `<span class="stb-nm">${name}</span>`;
      const form = (r.form || []).length
        ? (r.form || []).map((f) => `<span class="fch fch-${f}" title="${FORM_TITLE[f] || ''}">${FORM_AR[f] || ''}</span>`).join('')
        : '<span class="stb-noform">—</span>';
      return `<tr>
<td class="stb-pos"><span class="stb-chip">${r.pos}</span></td>
<th scope="row" class="stb-team">${crestOf(r.id)}${nm}</th>
<td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td>
${withGoals ? `<td class="stb-goals">${r.gf}</td><td class="stb-goals">${r.ga}</td>` : ''}
<td class="stb-gd">${r.gd > 0 ? `+${r.gd}` : r.gd}</td>
<td class="stb-pts">${r.pts}</td>
<td class="stb-form"><span class="stb-form-in">${form}</span></td>
</tr>`;
    })
    .join('');

  const note = opts.note === false
    ? ''
    : `<p class="stb-note">محسوب من نتائج المباريات المنتهية: 3 نقاط للفوز ونقطة للتعادل.</p>`;

  return `${note}<div class="stb-wrap">
<table class="stb">
${head}
<tbody>${body}</tbody>
</table>
</div>`;
}
