// ============================================================================
// الهدافون — أهداف كل بطولة محسوبة من أحداث المباريات نفسها
// ----------------------------------------------------------------------------
// مفيش واجهة للهدافين عند المزوّد (جرّبنا 10 مسارات، كلها 404). الأهداف موجودة
// في أحداث كل مباراة: /incidents/soccer/{id}. النوع 36 هدف، 37 هدف من ضربة
// جزاء، 39 هدف في مرماه (بيتحسب في النتيجة ومش بيتحسب للاعب).
//
// شرط العرض: مجموع الأهداف + الأهداف العكسية لازم يساوي النتيجة المنشورة في كل
// مباراة. لو مباراة واحدة اختلفت، البطولة كلها مش بنعرض لها جدول — لا جدول غلط
// أحسن من مفيش جدول.
// ============================================================================

export const GOAL_TYPES = new Set([36, 37]);
export const OWN_GOAL = 39;

const AR = /[\u0600-\u06FF]/;
const isArabic = (s) => AR.test(String(s || ''));

// الاسم: عربي لو كل أجزائه عربية، وإلا اللاتيني كامل. ممنوع خلط خطين في اسم واحد.
function nameOf(e) {
  const parts = [e.Fn, e.Ln].filter((x) => x && String(x).trim());
  let name = '';
  if (parts.length && parts.every(isArabic)) name = parts.join(' ');
  else {
    const latin = String(e.Pn || '').trim();
    name = latin || parts.join(' ');
  }
  name = fixOrder(oneScript(name));
  return { name, script: isArabic(name) ? 'ar' : (name ? 'latin' : '') };
}

// المزوّد أحيانًا بيبعت الاسم "اللقب، الاسم الأول" بفاصلة. الصفحة مبتطبعش فاصلة
// في اسم، والترتيب بيتقلب: "يامال، لامين" تبقى "لامين يامال".
function fixOrder(name) {
  if (!/[،,]/.test(name)) return name;
  const parts = String(name).split(/[،,]/).map((x) => x.trim()).filter(Boolean);
  if (parts.length !== 2) return parts.join(' ').trim();
  return `${parts[1]} ${parts[0]}`.trim();
}

// المزوّد أحيانًا يبعت الاسم مختلط: "براين Linssen". نختار خط واحد للصف كله.
function oneScript(name) {
  const tokens = String(name).split(/\s+/).filter(Boolean);
  if (!tokens.length) return '';
  const ar = tokens.filter(isArabic);
  const keep = ar.length ? ar : tokens.filter((t) => !isArabic(t));
  return keep.join(' ').trim();
}

// الهدف الواحد بيوصل أكتر من مرة في نفس المباراة (كهدف وكهدف عكسي، أو مكرر
// جوّه الحدث الأب). بنمسك الحالة بعد كل هدف (Sc) ونرتّبها، وبعدين نمشي على
// النتيجة من 0-0: كل خطوة لازم تزوّد فريق واحد بمقدار هدف واحد بالظبط. كده
// بنعرف الفريق اللي سجّل من غير ما نعتمد على ترتيب الجانبين في الحدث.
export function incidentsOf(doc) {
  const inc = (doc && doc.Incs) || {};
  const raw = [];
  for (const side of Object.keys(inc)) {
    const stack = [...(inc[side] || [])];
    while (stack.length) {
      const e = stack.pop();
      for (const sub of e.Incs || []) stack.push(sub);
      const it = e.IT;
      if (it !== OWN_GOAL && !GOAL_TYPES.has(it)) continue;
      raw.push({ minute: e.Min ?? 0, own: it === OWN_GOAL, playerId: e.ID ? String(e.ID) : '', sc: Array.isArray(e.Sc) ? e.Sc.map(Number) : null, ...nameOf(e) });
    }
  }
  // نفس الحالة = نفس الهدف
  const uniq = new Map();
  for (const g of raw) {
    const key = g.sc ? `S:${g.sc.join('-')}` : `M:${g.playerId}|${g.minute}|${g.own ? 'og' : 'g'}`;
    const cur = uniq.get(key);
    if (!cur || (cur.own && !g.own)) uniq.set(key, g);
  }
  const events = [...uniq.values()].sort((a, b) => (a.minute - b.minute) || (sum(a.sc) - sum(b.sc)));
  const running = [0, 0];
  const out = [];
  for (const g of events) {
    if (!g.sc) return { ok: false, why: 'goal without score state', events: [] };
    const d = [g.sc[0] - running[0], g.sc[1] - running[1]];
    if (d[0] + d[1] !== 1 || d[0] < 0 || d[1] < 0) return { ok: false, why: `score jump ${running.join('-')} -> ${g.sc.join('-')}`, events: [] };
    const scoredIndex = d[0] === 1 ? 0 : 1;
    running[0] = g.sc[0]; running[1] = g.sc[1];
    out.push({ ...g, teamIndex: g.own ? 1 - scoredIndex : scoredIndex });
  }
  return { ok: true, events: out, final: running };
}
const sum = (a) => (a ? a[0] + a[1] : 0);

// history: [{id, comp, date, home:{id,name}, away:{id,name}, score:{home,away}}]
// incidentsById: Map(id -> raw doc)
export function computeScorers(history, incidentsById, { teamsAr = {}, playersAr = {}, top = 20 } = {}) {
  const byComp = new Map();
  for (const m of history) {
    const comp = m.comp;
    if (!comp) continue;
    let acc = byComp.get(comp);
    if (!acc) { acc = { comp, matches: 0, withData: 0, goals: 0, scored: 0, bad: [], tally: new Map() }; byComp.set(comp, acc); }
    acc.matches += 1;
    const scoreGoals = (m.score?.home ?? 0) + (m.score?.away ?? 0);
    acc.scored += scoreGoals;
    const doc = incidentsById.get(String(m.id));
    if (!doc) { acc.bad.push({ id: String(m.id), why: 'no incidents' }); continue; }
    const res = incidentsOf(doc);
    if (!res.ok) { acc.bad.push({ id: String(m.id), why: res.why }); continue; }
    if (res.final[0] !== (m.score?.home ?? 0) || res.final[1] !== (m.score?.away ?? 0)) {
      acc.bad.push({ id: String(m.id), why: `incidents ${res.final.join('-')} != score ${m.score?.home}-${m.score?.away}` });
      continue;
    }
    acc.withData += 1;
    for (const g of res.events) {
      if (g.own || !g.playerId) continue;
      acc.goals += 1;
      const team = (g.teamIndex === 0 ? m.home : m.away) || {};
      const teamId = String(team.id || '');
      const teamAr = (teamsAr[teamId] && teamsAr[teamId].ar) || team.name || '';
      const row = acc.tally.get(g.playerId) || { playerId: g.playerId, name: g.name, script: g.script, team: teamAr, teamId, goals: 0 };
      row.goals += 1;
      if (!row.name && g.name) { row.name = g.name; row.script = g.script; }
      const pAr = playersAr[g.playerId];
      if (pAr && pAr.ar) { row.name = pAr.ar; row.script = 'ar'; row.nameSource = pAr.source || ''; }
      if (teamAr) row.team = teamAr;
      acc.tally.set(g.playerId, row);
    }
  }
  const out = new Map();
  for (const [comp, acc] of byComp) {
    const rows = [...acc.tally.values()].sort((a, b) => b.goals - a.goals || String(a.name).localeCompare(String(b.name), 'ar'));
    out.set(comp, {
      comp,
      ok: acc.bad.length === 0 && rows.length > 0,
      rows: rows.slice(0, top),
      matches: acc.matches,
      withData: acc.withData,
      goals: acc.goals,
      bad: acc.bad,
    });
  }
  return out;
}
