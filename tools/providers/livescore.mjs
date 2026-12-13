// ============================================================================
// مزود البيانات: الواجهة العامة (JSON) لموقع Livescore
// ----------------------------------------------------------------------------
// لا يوجد حساب ولا مفتاح API. الواجهة غير موثّقة رسميًا، لذلك:
//   - الصفحات لا تستدعيها أبدًا. الوحيد الذي يتصل بها هو tools/fetch-data.mjs
//     الذي يكتب data/fixtures.json.
//   - لتغيير المزود: اكتب ملفًا آخر في هذا المجلد بنفس الواجهة (meta, fetchDay,
//     normalizeEvent) واختره بـ --provider أو FIXTURES_PROVIDER.
//
// الشكل الخام: { Stages: [ { Sid, Cnm, Snm, Events: [ ... ] } ] }
// لكل حدث: Eid (المعرّف), Esd (وقت الانطلاق UTC بصيغة YYYYMMDDHHMMSS),
//           Eps (الحالة: NS / FT / HT / "62'" / Postp. / Canc. / AP ...),
//           Tr1/Tr2 (النتيجة), Trh1/Trh2 (نتيجة الشوط الأول), Trp1/Trp2 (الترجيح),
//           T1/T2 (الفريقان: ID, Nm), ErnInf (رقم الجولة).
// ============================================================================

export const meta = {
  id: 'livescore',
  label: 'Livescore public JSON feed',
  url_template: 'https://prod-cdn-mev-api.livescore.com/v1/api/app/date/soccer/{yyyymmdd}/0?countryCode=EG&locale=en',
  needs_key: false,
  documented_limits: null,
  notes_ar: 'واجهة عامة غير موثّقة رسميًا، بدون مفتاح أو حساب. لا تنشر حدودًا معلنة للاستخدام، لذلك نحدّ الطلبات عندنا: يوم واحد لكل طلب، تأخير 300 مللي بين الطلبات، وطلب واحد لكل يوم في كل تحديث.'
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// شعارات الفرق والبطولات: الواجهة ترسل اسم الملف فقط (T1[0].Img مثلًا "enet/8603.png"،
// وstage.badgeUrl مثل "2023-champions-league.png")، والمضيف هو CDN الخاص بالموقع نفسه.
// نبني الرابط الكامل هنا حتى لا يعرف مولّد الصفحات أي شيء عن المزود.
const TEAM_IMG = 'https://storage.lsmedia1.com/images/team/medium/';
const COMP_IMG = 'https://storage.lsmedia1.com/images/competition/medium/';

function imgUrl(base, file) {
  const s = String(file || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  return base + s.replace(/^\/+/, '');
}

function teamOf(t) {
  return {
    id: String(t.ID || ''),
    name: String(t.Nm || '').trim(),
    crest: imgUrl(TEAM_IMG, t.Img),
    abbr: String(t.Abr || '').trim() || null
  };
}

const STATUS = {
  ns: { state: 'upcoming' },
  ht: { state: 'live', label: 'HT' },
  ft: { state: 'finished' },
  ap: { state: 'finished', penalties: true },
  postp: { state: 'postponed' },
  canc: { state: 'cancelled' },
  aband: { state: 'abandoned' },
  int: { state: 'interrupted' },
  tofi: { state: 'unknown' }
};

function classify(raw) {
  const s = String(raw || '').trim();
  // الدقيقة العادية "62'" والوقت بدل الضائع "90+5'"
  const live = /^(\d+)(?:\+(\d+))?'$/.exec(s);
  if (live) return { state: 'live', minute: live[2] ? `${live[1]}+${live[2]}` : Number(live[1]) };
  const key = s.toLowerCase().replace(/\.$/, '');
  if (STATUS[key]) return { ...STATUS[key] };
  return { state: 'unknown', raw: s };
}

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// "20261209180000" -> Date (UTC)
function parseUtcStamp(v) {
  const s = String(v || '');
  if (!/^\d{14}$/.test(s)) return null;
  const d = new Date(Date.UTC(
    Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)),
    Number(s.slice(8, 10)), Number(s.slice(10, 12)), Number(s.slice(12, 14))
  ));
  return Number.isNaN(d.getTime()) ? null : d;
}

// ============================================================================
// تفاصيل المباراة (تشكيل، أحداث، إحصائيات، معلومات الملعب)
// ----------------------------------------------------------------------------
// نفس المزود لكن مضيف مختلف: prod-cdn-public-api، بدون مفتاح أيضًا.
// كل نداء يُرجع null عند الفشل بدل ما يوقف التحديث كله، لأن صفحة المباراة
// تقدر تعيش بناقص قسم.
// ============================================================================

const DETAIL_API = 'https://prod-cdn-public-api.lsmedia1.com/v1/api/app';

// أنواع الأحداث في المزود (IT) كما تظهر في صفحة الموقع نفسه
const INCIDENT_TYPES = {
  36: 'goal',
  37: 'penalty_goal',
  38: 'penalty_missed',
  39: 'own_goal',
  43: 'yellow',
  44: 'second_yellow',
  45: 'red',
  62: 'shot_missed',
  63: 'assist'
};

const POS_LABEL = { 1: 'GK', 2: 'DF', 3: 'MF', 4: 'FW' };

function playerOf(p) {
  if (!p) return null;
  return {
    id: String(p.Aid || p.Pid || p.ID || ''),
    name: String(p.Pn || `${p.Fn || ''} ${p.Ln || ''}`).trim(),
    full_name: String(`${p.Fn || ''} ${p.Ln || ''}`).trim(),
    shirt: p.Snu ?? null,
    pos: POS_LABEL[p.Pos] || null,
    pos_name: p.Pon || null,
    rate: p.Rate ? Number(p.Rate) : null
  };
}

async function getDetail(path, locale = 'en') {
  const url = `${DETAIL_API}${path}${path.includes('?') ? '&' : '?'}countryCode=EG&locale=${locale}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(15000)
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === 1) return null;
      await new Promise((r) => setTimeout(r, 600));
    }
  }
  return null;
}

function formationOf(fo) {
  const parts = (fo || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return parts.length >= 2 ? parts.join('-') : null;
}

function sideOf(tnb) {
  return Number(tnb) === 2 ? 'away' : 'home';
}

function normalizeLineups(raw) {
  if (!raw || !Array.isArray(raw.Lu) || !raw.Lu.length) return null;
  const teams = [];
  const nameById = new Map();
  for (const t of raw.Lu) {
    const ps = Array.isArray(t.Ps) ? t.Ps : [];
    for (const p of ps) nameById.set(String(p.Aid || p.Pid || ''), String(p.Pn || `${p.Fn || ''} ${p.Ln || ''}`).trim());
    for (const p of t.IS || []) nameById.set(String(p.Aid || p.Pid || ''), String(p.Pn || `${p.Fn || ''} ${p.Ln || ''}`).trim());
    teams.push({
      side: sideOf(t.Tnb),
      formation: formationOf(t.Fo),
      starters: ps.filter((p) => p.PosA >= 1 && p.PosA <= 4).map(playerOf),
      bench: ps.filter((p) => p.PosA === 5).map(playerOf),
      coach: playerOf(ps.find((p) => p.PosA === 10) || null),
      unavailable: (t.IS || []).map((p) => ({
        ...playerOf(p),
        reason: p.Rs || null,
        return_label: p.RtonS || null
      }))
    });
  }
  const subs = [];
  for (const list of Object.values(raw.Subs || {})) {
    for (const e of list || []) {
      subs.push({
        minute: e.Min ?? null,
        side: sideOf(e.Nm),
        player_in: e.Pn || null,
        player_in_id: String(e.Aid || e.AID || '') || null,
        player_out: nameById.get(String(e.IDo || e.AIDo || '')) || null,
        player_out_id: String(e.IDo || e.AIDo || '') || null
      });
    }
  }
  subs.sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));
  const confirmed = teams.some((t) => t.starters.length >= 11);
  return { status: confirmed ? 'confirmed' : 'pending', teams, subs };
}


// Localized records sometimes contain separate fields, or a family-first
// label with an explicit comma. Never guess the order of an unmarked label.
function arabicPart(value) {
  const text = String(value || '').trim().replace(/\s+/g, ' ');
  return /[\p{Script=Arabic}]/u.test(text) && !/[\p{Script=Latin}\d]/u.test(text) ? text : '';
}

export function arabicLineupName(p) {
  const first = arabicPart(p?.Fn);
  const last = arabicPart(p?.Ln);
  if (!last) return ''; // a given name alone is not a reliable replacement
  if (/[,،]/.test(last)) {
    const parts = last.split(/[,،]/).map(arabicPart);
    return parts.length === 2 && parts.every(Boolean) ? `${parts[1]} ${parts[0]}` : '';
  }
  if (!first || last === first || last.startsWith(`${first} `)) return last;
  return `${first} ${last}`;
}

function applyArabicNames(lineups, rawAr) {
  if (!lineups || !rawAr || !Array.isArray(rawAr.Lu)) return lineups;
  const arById = new Map();
  for (const t of rawAr.Lu) {
    for (const p of [...(t.Ps || []), ...(t.IS || [])]) {
      const pid = String(p.Aid || p.Pid || '');
      const ar = arabicLineupName(p);
      if (pid && ar && !arById.has(pid)) arById.set(pid, ar);
    }
  }
  if (!arById.size) return lineups;
  const fix = (p) => {
    if (!p) return p;
    const ar = arById.get(String(p.id || ''));
    if (ar && ar !== p.name) p.name_ar = ar;
    return p;
  };
  for (const t of lineups.teams || []) {
    (t.starters || []).forEach(fix);
    (t.bench || []).forEach(fix);
    (t.unavailable || []).forEach(fix);
    fix(t.coach);
  }
  lineups.names_locale = 'ar';
  return lineups;
}

function normalizePrevious(raw) {
  if (!raw || (!raw.T1 && !raw.T2)) return null;
  const sides = [];
  for (const [key, side] of [['T1', 'home'], ['T2', 'away']]) {
    const entry = raw[key];
    if (!entry || !entry.Lu || !Array.isArray(entry.Lu.Ps) || !entry.Lu.Ps.length) continue;
    const ownId = String(entry.Tid || '');
    const other = entry.T1 && String(entry.T1.ID) === ownId ? entry.T2 : entry.T1;
    sides.push({
      side,
      formation: formationOf(entry.Lu.Fo),
      starters: entry.Lu.Ps.filter((p) => p.PosA >= 1 && p.PosA <= 4).map(playerOf),
      coach: playerOf(entry.Coach || null),
      unavailable: (entry.IS || []).map((p) => ({ ...playerOf(p), reason: p.Rs || null, return_label: p.RtonS || null })),
      from: {
        match_id: String(entry.Eid || ''),
        kickoff_utc: entry.Esd ? new Date(Number(entry.Esd)).toISOString() : null,
        opponent: other ? String(other.Nm || '') : null
      }
    });
  }
  return sides.length ? { sides } : null;
}

function normalizeIncidents(raw) {
  if (!raw || !raw.Incs) return null;
  const events = [];
  for (const [period, list] of Object.entries(raw.Incs)) {
    for (const item of list || []) {
      const subs = Array.isArray(item.Incs) ? item.Incs : [];
      const base = {
        period: Number(period),
        minute: item.Min ?? null,
        extra: item.MinEx || null,
        side: sideOf(item.Nm),
        sort: item.Sor || 0
      };
      const score = item.Sc ? { home: Number(item.Sc[0]), away: Number(item.Sc[1]) } : null;
      if (subs.length) {
        const scorer = subs.find((s) => [36, 37, 38, 39].includes(s.IT)) || subs[0];
        const assist = subs.find((s) => s.IT === 63);
        events.push({
          ...base,
          type: INCIDENT_TYPES[scorer.IT] || 'other',
          player: playerOf(scorer),
          assist: assist ? playerOf(assist) : null,
          sub: scorer.PosA === 5,
          score
        });
      } else {
        events.push({
          ...base,
          type: INCIDENT_TYPES[item.IT] || 'other',
          player: playerOf(item),
          assist: null,
          sub: item.PosA === 5,
          reason: item.IR || null,
          score
        });
      }
    }
  }
  events.sort((a, b) => (a.minute - b.minute) || ((a.extra || 0) - (b.extra || 0)) || (a.sort - b.sort));
  return events;
}

function normalizeStatistics(raw) {
  if (!raw || !Array.isArray(raw.Stat) || raw.Stat.length < 2) return null;
  const teams = raw.Stat.map((t) => {
    const stats = {};
    for (const [k, v] of Object.entries(t)) {
      if (k === 'Tnb') continue;
      if (v === null || v === undefined || v === '') continue;
      stats[k] = typeof v === 'number' ? v : Number(v);
    }
    return { side: sideOf(t.Tnb), stats };
  });
  const halves = [];
  for (const row of raw.PStat || []) {
    const first = row['1'] || row['2'];
    if (!first) continue;
    const side = sideOf(first.Tnb);
    const strip = (o) => {
      const out = {};
      for (const [k, v] of Object.entries(o || {})) {
        if (k === 'Tnb' || v === null || v === undefined || v === '') continue;
        out[k] = Number(v);
      }
      return out;
    };
    halves.push({ side, first: strip(row['1']), second: strip(row['2']) });
  }
  return { teams, halves };
}

function normalizeInfo(raw) {
  if (!raw) return null;
  const ref = (raw.Refs || [])[0] || null;
  return {
    venue: raw.Vnm || null,
    city: raw.Vcy || null,
    spectators: raw.Vsp ?? null,
    neutral: Boolean(raw.Vneut),
    referee: ref ? String(ref.Nm || '') || null : null,
    referee_country: ref ? String(ref.Cn || '') || null : null
  };
}

// A separate, paced fetch for the historical lineup-only pass. Do not retry
// throttling in-line: stop this batch and keep the captured data.
let nextFinalLineupAt = 0;
export async function fetchFinalLineups(eventId) {
  const id = String(eventId);
  if (!/^\d+$/.test(id)) return null;
  const fetchLocale = async (locale) => {
    await new Promise(r => setTimeout(r, Math.max(0, nextFinalLineupAt - Date.now())));
    const res = await fetch(`${DETAIL_API}/lineups/soccer/${id}?countryCode=EG&locale=${locale}`, {
      headers: {'User-Agent': UA, Accept: 'application/json'}, signal: AbortSignal.timeout(15000)
    });
    nextFinalLineupAt = Date.now() + 2000;
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`LiveScore HTTP ${res.status}`);
    return res.json();
  };
  const lineups = normalizeLineups(await fetchLocale('en'));
  if (lineups?.teams?.length !== 2 || !lineups.teams.every(t => t.starters.length === 11)) return null;
  return applyArabicNames(lineups, await fetchLocale('ar'));
}

// كل تفاصيل مباراة واحدة. النداءات متتابعة بفاصل صغير: المزود غير موثّق.
export async function fetchMatchDetail(eventId, { gapMs = 250 } = {}) {
  const id = String(eventId);
  const out = { id, fetched_at: new Date().toISOString() };
  const wait = () => new Promise((r) => setTimeout(r, gapMs));

  out.lineups = normalizeLineups(await getDetail(`/lineups/soccer/${id}`));
  if (out.lineups) {
    await wait();
    applyArabicNames(out.lineups, await getDetail(`/lineups/soccer/${id}`, 'ar'));
  }
  await wait();
  out.incidents = normalizeIncidents(await getDetail(`/incidents/soccer/${id}`));
  await wait();
  out.statistics = normalizeStatistics(await getDetail(`/statistics/soccer/${id}`));
  await wait();
  out.info = normalizeInfo(await getDetail(`/info/soccer/${id}`));

  // التشكيل السابق: مطلوب فقط لو التشكيل الرسمي لم يُعلن بعد
  if (!out.lineups || out.lineups.status !== 'confirmed') {
    await wait();
    out.previous_lineups = normalizePrevious(await getDetail(`/lineups-p/soccer/${id}`));
  }
  return out;
}

// يوم واحد (بتوقيت UTC) كما يسميه المزود: 'YYYY-MM-DD'
export async function fetchDay(dateUtc) {
  const ymd = dateUtc.replace(/-/g, '');
  const url = meta.url_template.replace('{yyyymmdd}', ymd);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(18000)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${dateUtc}`);
      const json = await res.json();
      return Array.isArray(json.Stages) ? json.Stages : [];
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr;
}

// تحويل حدث خام إلى شكل موحّد (بدون أسماء عربية ولا قنوات: هذا عمل fetch-data)
export function normalizeEvent(ev, stage) {
  const kickoff = parseUtcStamp(ev.Esd);
  if (!kickoff) return null;
  const home = ev.T1 && ev.T1[0];
  const away = ev.T2 && ev.T2[0];
  if (!home || !away) return null;

  const st = classify(ev.Eps);
  const scoreHome = num(ev.Tr1);
  const scoreAway = num(ev.Tr2);
  const htHome = num(ev.Trh1);
  const htAway = num(ev.Trh2);
  const penHome = num(ev.Trp1);
  const penAway = num(ev.Trp2);
  const hasScore = scoreHome !== null && scoreAway !== null && (st.state === 'finished' || st.state === 'live');

  return {
    id: String(ev.Eid),
    stage_id: String(stage.Sid),
    stage_name: stage.Snm || '',
    kickoff_utc: kickoff.toISOString(),
    status_raw: String(ev.Eps || ''),
    state: st.state,
    minute: st.minute ?? null,
    penalties: Boolean(st.penalties) && penHome !== null && penAway !== null,
    home: teamOf(home),
    away: teamOf(away),
    comp_mark: imgUrl(COMP_IMG, stage.badgeUrl),
    score: hasScore ? { home: scoreHome, away: scoreAway } : null,
    ht: htHome !== null && htAway !== null ? { home: htHome, away: htAway } : null,
    pen: penHome !== null && penAway !== null ? { home: penHome, away: penAway } : null,
    // مستوى التغطية: 0 تغطية كاملة، 2 نتيجة فقط (بدون إحصائيات ولا أحداث في الغالب)
    coverage: num(ev.Ecov) ?? 0,
    round: /^\d+$/.test(String(ev.ErnInf || '')) && Number(ev.ErnInf) > 0 ? String(ev.ErnInf) : null
  };
}
