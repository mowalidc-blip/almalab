// ============================================================================
// standings — جداول البطولات محسوبة من نتائج المباريات المنتهية فقط
// ----------------------------------------------------------------------------
// القواعد: 3 نقاط للفوز، نقطة للتعادل، الترتيب: النقاط ثم فارق الأهداف ثم
// الأهداف المسجلة ثم الاسم. مفيش مواجهات مباشرة (head-to-head) — مش منفذة.
//
// شرط العرض: لو فريق لعب أقل من نصف مباريات أكتر فريق لعبًا في البطولة،
// الجدول ناقص ومش بنعرضه خالص. لا جدول غلط أحسن من مفيش جدول.
// ============================================================================

export function computeStandings(matches, compSlug) {
  const rows = new Map();
  const get = (team) => {
    const id = String(team.id);
    if (!rows.has(id)) {
      rows.set(id, { id, name: team.name, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 });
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
    home.p += 1; away.p += 1;
    home.gf += gh; home.ga += ga;
    away.gf += ga; away.ga += gh;
    if (gh > ga) { home.w += 1; away.l += 1; }
    else if (gh < ga) { away.w += 1; home.l += 1; }
    else { home.d += 1; away.d += 1; }
  }

  const list = [...rows.values()].map((r) => ({ ...r, gd: r.gf - r.ga, pts: r.w * 3 + r.d }));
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

export function renderStandings(table, esc) {
  if (!table.ok || !table.rows.length) return '';
  const head = `<thead><tr>
<th scope="col" class="st-pos">#</th>
<th scope="col" class="st-team">الفريق</th>
<th scope="col" title="لعب">ل</th>
<th scope="col" title="فاز">ف</th>
<th scope="col" title="تعادل">ت</th>
<th scope="col" title="خسر">خ</th>
<th scope="col" class="st-goals" title="أهداف له">له</th>
<th scope="col" class="st-goals" title="أهداف عليه">عليه</th>
<th scope="col" title="فارق الأهداف">+/-</th>
<th scope="col" class="st-pts" title="النقاط">نقاط</th>
</tr></thead>`;
  const body = table.rows
    .map((r) => `<tr>
<td class="st-pos">${r.pos}</td>
<th scope="row" class="st-team"><span class="st-nm">${esc(r.name)}</span></th>
<td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td class="st-goals">${r.gf}</td><td class="st-goals">${r.ga}</td>
<td class="st-gd">${r.gd > 0 ? `+${r.gd}` : r.gd}</td><td class="st-pts">${r.pts}</td>
</tr>`)
    .join('');
  const colgroup = `<colgroup>
<col class="c-pos"><col class="c-team"><col class="c-n"><col class="c-n"><col class="c-n"><col class="c-n"><col class="c-goals"><col class="c-goals"><col class="c-gd"><col class="c-pts">
</colgroup>`;
  return `<p class="st-note">ترتيب البطولة محسوب من نتائج المباريات المنتهية: 3 نقاط للفوز ونقطة للتعادل.</p>
<div class="st-wrap">
<table class="st">
${colgroup}
${head}
<tbody>${body}</tbody>
</table>
</div>`;
}
