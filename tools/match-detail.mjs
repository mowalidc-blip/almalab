// ============================================================================
// أقسام صفحة المباراة: التشكيل، الأحداث، الإحصائيات، التقييمات، وملخص الأرقام
// ----------------------------------------------------------------------------
// هذا الملف لا يعرف شيئًا عن المزود: يستقبل التفاصيل الموحّدة التي كتبها
// tools/fetch-data.mjs في data/match-details/{id}.json، ويكتب HTML فقط.
// كل قسم بيختفي لو بياناته مش موجودة، من غير أي صفر أو قيمة وهمية.
// ============================================================================

const AR_STAT = {
  Xg: 'أهداف متوقعة (xG)',
  Pss: 'الاستحواذ %',
  Shon: 'تسديدات على المرمى',
  Shof: 'تسديدات خارج المرمى',
  Shbl: 'تسديدات مصدودة',
  Shwd: 'تسديدات في العارضة',
  Cos: 'ركنيات',
  Ofs: 'تسلل',
  Fls: 'أخطاء',
  Ycs: 'بطاقات صفراء',
  Rcs: 'بطاقات حمراء',
  YRcs: 'طرد بعد إنذارين',
  // Crs مش معروض: قيم المزود مش بتتصرف زي العرضيات (نص الفرق صفر،
  // والمتوسط ٢٫٤ لمباراة كاملة) فمش هنعرض صف معناه مش متأكدين منه.
  Ths: 'رميات التماس',
  Gks: 'تصديات الحارس',
  Goa: 'ركلات مرمى'
};

const STAT_ORDER = ['Xg', 'Pss', 'Shon', 'Shof', 'Shbl', 'Shwd', 'Cos', 'Ofs', 'Fls', 'Ycs', 'Rcs', 'YRcs', 'Ths', 'Gks', 'Goa'];

const AR_EVENT = {
  goal: 'هدف',
  penalty_goal: 'هدف من ركلة جزاء',
  own_goal: 'هدف عكسي',
  penalty_missed: 'ركلة جزاء مهدرة',
  yellow: 'إنذار',
  second_yellow: 'إنذار ثانٍ',
  red: 'طرد',
  shot_missed: 'تسديدة مهدرة',
  substitution: 'تبديل'
};

const AR_POS = { GK: 'حارس', DF: 'دفاع', MF: 'وسط', FW: 'هجوم' };

function minuteLabel(minute, extra) {
  if (minute === null || minute === undefined) return '';
  return extra ? `${minute}+${extra}'` : `${minute}'`;
}

function statValue(v) {
  if (v === null || v === undefined) return '';
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

// --------------------------------- الأحداث ---------------------------------
function eventIcon(type) {
  if (type === 'goal' || type === 'penalty_goal' || type === 'own_goal') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8.4l3.2 2.3-1.2 3.7h-4l-1.2-3.7z"/><path d="M12 4.4v4M5 9.6l4.2 1.4M19 9.6l-4.2 1.4M8.2 19.2l1.8-4.8M15.8 19.2L14 14.4"/></svg>';
  }
  if (type === 'yellow' || type === 'second_yellow' || type === 'red') {
    const cls = type === 'red' ? 'card-disc red' : 'card-disc yellow';
    return `<span class="${cls}" aria-hidden="true"></span>`;
  }
  if (type === 'substitution') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>';
  }
  if (type === 'penalty_missed' || type === 'shot_missed') {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M9 9l6 6M15 9l-6 6"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>';
}


// ---- ترجمة حقول تأتي بالإنجليزية من البيانات ----
const AR_MONTH = { january: 'يناير', february: 'فبراير', march: 'مارس', april: 'أبريل', may: 'مايو', june: 'يونيو', july: 'يوليو', august: 'أغسطس', september: 'سبتمبر', october: 'أكتوبر', november: 'نوفمبر', december: 'ديسمبر', jan: 'يناير', feb: 'فبراير', mar: 'مارس', apr: 'أبريل', jun: 'يونيو', jul: 'يوليو', aug: 'أغسطس', sep: 'سبتمبر', oct: 'أكتوبر', nov: 'نوفمبر', dec: 'ديسمبر' };
const AR_PART = [
  [/hamstring/, 'العضلة الخلفية'], [/muscle/, 'عضلية'], [/ankle/, 'الكاحل'], [/thigh/, 'الفخذ'],
  [/knee/, 'الركبة'], [/calf/, 'السمانة'], [/groin/, 'أصل الفخذ'], [/achilles/, 'وتر أخيل'],
  [/concussion/, 'ارتجاج'], [/shoulder/, 'الكتف'], [/back/, 'الظهر'], [/head/, 'الرأس'],
  [/foot/, 'القدم'], [/hip/, 'الورك'], [/hand/, 'اليد'], [/arm/, 'الذراع'], [/neck/, 'الرقبة'],
  [/leg/, 'الساق'], [/toe/, 'إصبع القدم'], [/finger/, 'الإصبع'], [/eye/, 'العين']
];
export function arInjuryReason(v) {
  const t = String(v || '').toLowerCase();
  if (!t) return '';
  if (/susp/.test(t)) return 'إيقاف';
  if (/(ill|sick|virus|covid|flu)/.test(t)) return 'مرض';
  if (/concussion/.test(t)) return 'ارتجاج';
  if (/(fracture|broken)/.test(t)) return 'كسر';
  for (const [re, ar] of AR_PART) {
    if (re.test(t)) return ar === 'عضلية' ? 'إصابة عضلية' : `إصابة ${ar}`;
  }
  if (/knock|strain|problem|injur/.test(t)) return 'إصابة';
  return 'إصابة';
}
export function arReturnLabel(v) {
  const t = String(v || '').trim().toLowerCase();
  if (!t) return '';
  const m = t.match(/(early|mid|late)[\s-]*([a-z]+)/);
  if (m) {
    const pre = { early: 'أوائل', mid: 'منتصف', late: 'أواخر' }[m[1]];
    const mo = AR_MONTH[m[2]];
    if (mo) return `${pre} ${mo}`;
  }
  const w = t.match(/(\d+)\s*(day|week|month)/);
  if (w) {
    const unit = { day: 'يوم', week: 'أسبوع', month: 'شهر' }[w[2]];
    return `${w[1]} ${unit}`;
  }
  if (/few weeks/.test(t)) return 'أسابيع قليلة';
  if (/weeks/.test(t)) return 'أسابيع';
  if (/(unknown|doubtful|n\/a|day to day)/.test(t)) return '';
  return '';
}
export function arOrBlank(v) {
  const t = String(v || '');
  return /[\u0600-\u06FF]/.test(t) ? t : '';
}

// --------------------------- التبديلات: إزالة التكرار ---------------------------
// المزود يرسل التبديل الواحد مرتين متجاورتين: مرة (داخل: أ، خارج: ب) ومرة
// (داخل: ب، خارج: أ)، وبأشكال أسماء مختلفة (اسم مختصر مقابل اسم رباعي).
// نطوي كل زوج إلى تبديل واحد، ونحدد الاتجاه من التشكيل: من كان أساسيًا خرج،
// ومن كان على مقاعد البدلاء دخل. والاسم الأطول هو الذي يُعرض.
function nameTokens(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
}

function nameKey(s) {
  const t = nameTokens(s);
  if (!t.length) return '';
  return `${t[t.length - 1]}:${t.length > 1 ? t[0][0] : ''}`;
}

// نفس اللاعب بأشكال اسم مختلفة: اللقب نفسه، أو لقب أحدهما داخل اسم الآخر،
// أو الاسم الأول نفسه في الأسماء المختصرة.
function sameName(a, b) {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return false;
  const sa = ta[ta.length - 1];
  const sb = tb[tb.length - 1];
  if (sa === sb) return true;
  if (ta.length === 1 || tb.length === 1) return ta[0] === tb[0] || ta.includes(sb) || tb.includes(sa);
  if (tb.includes(sa) && ta[0][0] === tb[0][0]) return true;
  if (ta.includes(sb) && ta[0][0] === tb[0][0]) return true;
  if (ta[0] === tb[0]) return true;
  return false;
}

const fuller = (a, b) => (String(b || '').length > String(a || '').length ? String(b) : String(a));

function playerState(lu, side, name) {
  const team = ((lu && lu.teams) || []).find((t) => t.side === side);
  if (!team) return null;
  const hit = (list) => (list || []).some((p) => sameName(p.full_name || p.name, name) || sameName(p.name, name));
  if (hit(team.starters)) return 'xi';
  if (hit(team.bench)) return 'bench';
  return null;
}

export function dedupeSubs(detail) {
  const lu = detail && detail.lineups;
  const groups = new Map();
  for (const s of (lu && lu.subs) || []) {
    if (!s || !s.player_in) continue;
    const k = `${s.side}|${s.minute}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  const rows = [];
  for (const list of groups.values()) {
    const used = new Array(list.length).fill(false);
    for (let i = 0; i < list.length; i++) {
      if (used[i]) continue;
      const a = list[i];
      let mate = -1;
      if (a.player_in_id && a.player_out_id) {
        for (let j = i + 1; j < list.length; j++) {
          if (used[j]) continue;
          const b = list[j];
          if (b.player_in_id === a.player_out_id && b.player_out_id === a.player_in_id) { mate = j; break; }
        }
      }
      if (mate < 0) {
        for (let j = i + 1; j < list.length; j++) {
          if (used[j]) continue;
          const b = list[j];
          if (sameName(b.player_in, a.player_out) && sameName(b.player_out, a.player_in)) { mate = j; break; }
        }
      }
      used[i] = true;
      let inName = String(a.player_in || '');
      let outName = String(a.player_out || '');
      if (mate >= 0) {
        used[mate] = true;
        const b = list[mate];
        inName = fuller(inName, b.player_out);
        outName = fuller(outName, b.player_in);
      }
      rows.push({ minute: a.minute, side: a.side, inName, outName });
    }
  }
  rows.sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));
  return rows.map((r) => {
    const inState = playerState(lu, r.side, r.inName);
    const outState = playerState(lu, r.side, r.outName);
    const flip = inState === 'xi' && outState === 'bench';
    return { minute: r.minute, side: r.side, player: flip ? r.outName : r.inName, out: flip ? r.inName : r.outName };
  });
}

export function renderEvents(detail, m, esc) {
  const main = [];
  const subs = [];
  for (const e of detail.incidents || []) {
    if (e.type === 'shot_missed') continue; // ضجيج بلا قيمة في صفحة المباراة
    main.push({
      minute: e.minute,
      extra: e.extra,
      side: e.side,
      type: e.type,
      player: e.player ? (e.player.name_ar || e.player.name) : '',
      assist: e.assist ? (e.assist.name_ar || e.assist.name) : '',
      reason: e.reason || '',
      score: e.score
    });
  }
  for (const s of dedupeSubs(detail)) {
    subs.push({
      minute: s.minute,
      extra: null,
      side: s.side,
      type: 'substitution',
      player: s.player,
      assist: '',
      out: s.out,
      score: null
    });
  }
  if (!main.length && !subs.length) return '';
  const byMinute = (a, b) => (a.minute - b.minute) || ((a.extra || 0) - (b.extra || 0));
  main.sort(byMinute);
  subs.sort(byMinute);

  const row = (e) => {
    const label = AR_EVENT[e.type] || 'حدث';
    const sub = e.type === 'substitution'
      ? (e.out ? `خرج: ${esc(e.out)}` : '')
      : (e.assist ? `صناعة: ${esc(e.assist)}` : (e.reason ? esc(e.reason) : ''));
    const tag = e.side === 'home' ? (m.home.abbr || '') : (m.away.abbr || '');
    return `<li class="tl-i ${e.side}">
  <span class="tl-min">${esc(minuteLabel(e.minute, e.extra))}</span>
  <span class="tl-ev"><span class="tl-ic">${eventIcon(e.type)}</span>
    <span class="tl-tx"><b><bdi>${esc(e.player || label)}</bdi></b><span class="tl-sub">${esc(label)}${sub ? ` · ${sub}` : ''}</span></span>
    ${tag ? `<span class="tl-tag">${esc(tag)}</span>` : ''}</span>
</li>`;
  };

  const mainList = main.length
    ? `<ol class="tl">${main.map(row).join('\n')}</ol>`
    : '<p class="sec-note">لا أهداف ولا بطاقات مسجّلة حتى الآن.</p>';
  const subList = subs.length
    ? `<details class="split-wrap"><summary>التبديلات (${subs.length})</summary><ol class="tl">${subs.map(row).join('\n')}</ol></details>`
    : '';

  return `<section class="sec" id="events" aria-labelledby="events-h">
  <div class="sec-h"><h2 id="events-h">الأهداف والبطاقات</h2><span class="sec-n">${main.length} حدثًا</span></div>
  ${mainList}
  ${subList}
</section>`;
}

// -------------------------------- الإحصائيات --------------------------------
export function renderStats(detail, m, esc, crest) {
  const st = detail.statistics;
  if (!st || !st.teams || st.teams.length < 2) return '';
  const home = st.teams.find((t) => t.side === 'home');
  const away = st.teams.find((t) => t.side === 'away');
  if (!home || !away) return '';

  const rows = STAT_ORDER.filter((k) => {
    const a = home.stats[k];
    const b = away.stats[k];
    if (a === undefined && b === undefined) return false;
    return !((a || 0) === 0 && (b || 0) === 0);
  }).map((k) => {
    const a = home.stats[k] || 0;
    const b = away.stats[k] || 0;
    const total = a + b;
    const pct = total > 0 ? Math.round((a / total) * 100) : 50;
    return `<div class="bar">
    <span class="bar-v is-home">${esc(statValue(a))}</span>
    <span class="bar-l">${esc(AR_STAT[k] || k)}</span>
    <span class="bar-v is-away">${esc(statValue(b))}</span>
    <span class="bar-track"><span class="bar-fill" style="width:${pct}%"></span></span>
  </div>`;
  }).join('\n');

  const halfTable = (label, key) => {
    const rowsH = STAT_ORDER.filter((k) => {
      const a = (home[key] || {})[k];
      const b = (away[key] || {})[k];
      return !((a || 0) === 0 && (b || 0) === 0);
    }).map((k) => `<tr><td>${esc(statValue((home[key] || {})[k] || 0))}</td><th scope="row">${esc(AR_STAT[k] || k)}</th><td>${esc(statValue((away[key] || {})[k] || 0))}</td></tr>`).join('');
    return rowsH ? `<h3>${esc(label)}</h3><table class="split"><tbody>${rowsH}</tbody></table>` : '';
  };
  const halves = (st.halves && st.halves.length)
    ? `<details class="split-wrap"><summary>تفصيل الشوطين</summary>
    <div class="split-grid">
      <div>${halfTable('الشوط الأول', 'first')}</div>
      <div>${halfTable('الشوط الثاني', 'second')}</div>
    </div></details>`
    : '';

  return `<section class="sec" id="stats" aria-labelledby="stats-h">
  <div class="sec-h"><h2 id="stats-h">الإحصائيات</h2><span class="sec-n">${esc(m.home.name)} يمينًا</span></div>
  <div class="bars">
    <div class="bars-head">
      <span class="bh is-home">${crest ? crest(m.home, 18) : ''}<span>${esc(m.home.name)}</span></span>
      <span class="bh is-away"><span>${esc(m.away.name)}</span>${crest ? crest(m.away, 18) : ''}</span>
    </div>
${rows}
  </div>
  ${halves}
</section>`;
}

// --------------------------------- التشكيل ---------------------------------
function formationChip(f, esc) {
  return f ? `<span class="chip"><bdi dir="ltr">${esc(f)}</bdi></span>` : '';
}

// الاسم العربي إن وُجد، واللاتيني يبقى ظاهرًا بجانبه في القوائم.
function pName(p, esc, withLatin = true) {
  if (p && p.name_ar && p.name_ar !== p.name) {
    return `<bdi>${esc(p.name_ar)}</bdi>${withLatin ? `<span class="xi-lat">${esc(p.name)}</span>` : ''}`;
  }
  return `<bdi>${esc((p && p.name) || '')}</bdi>`;
}

function playerRow(p, esc, extra = '') {
  const num = p.shirt !== null && p.shirt !== undefined ? `<span class="xi-n">${esc(String(p.shirt))}</span>` : '<span class="xi-n"></span>';
  const pos = p.pos ? `<span class="xi-p">${esc(AR_POS[p.pos] || p.pos)}</span>` : '';
  const nm = p.name_ar && p.name_ar !== p.name
    ? `<bdi>${esc(p.name_ar)}</bdi><span class="xi-lat">${esc(p.name)}</span>`
    : `<bdi>${esc(p.name)}</bdi>`;
  return `<li class="xi-r">${num}<span class="xi-nm">${nm}</span>${pos}${extra}</li>`;
}

// ------------------------------ لوحة التشكيل ------------------------------
function initialsOf(p) {
  const n = String((p && (p.name_ar || p.full_name || p.name)) || '').trim();
  const parts = n.split(/\s+/).filter(Boolean);
  if (!parts.length) return '؟';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// لا يوجد لون للنادي في بيانات المزود؛ لون ثابت لكل فريق من معرّفه من لوحة
// ألوان واضحة ومتباعدة، حتى تتوفر ألوان الأندية الحقيقية.
const TINTS = ['#1b1b1f', '#0b3d91', '#8c1c13', '#c8102e', '#5b2d8e', '#0f7b8a', '#2d6a4f', '#a8763e', '#d94f04', '#1d4ed8', '#7a1f5c', '#3a3a44'];
function teamTint(id, name) {
  const s = String(id || name || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return TINTS[h % TINTS.length];
}

function pitchLayout(lu) {
  const starters = (lu && lu.starters) || [];
  if (starters.length !== 11) return null;
  const digits = String((lu && lu.formation) || '').split('-').map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (digits.length >= 2 && digits.reduce((a, b) => a + b, 0) === 10) {
    const rest = starters.slice(1);
    return { gk: starters[0], rows: digits.map((n) => rest.splice(0, n)) };
  }
  const g = { GK: [], DF: [], MF: [], FW: [] };
  for (const p of starters) (g[p.pos] || g.MF).push(p);
  const rows = [g.DF, g.MF, g.FW].filter((r) => r.length);
  if (!rows.length) return null;
  return { gk: g.GK[0] || starters[0], rows };
}

const PITCH_CSS = `<style>
.pch-wrap{margin:12px 0 6px}
.xi-grid.is-pitch{grid-template-columns:1fr}
.pch-field{position:relative;width:100%;max-width:520px;margin:0 auto;aspect-ratio:3/4.05;border-radius:14px;overflow:hidden;border:1px solid var(--line);
  background:repeating-linear-gradient(180deg,#1f6b46 0 8.33%,#1b603f 8.33% 16.66%);
  box-shadow:inset 0 0 0 6px rgba(255,255,255,.09)}
.pch-line{position:absolute;inset:6px;border:1.5px solid rgba(255,255,255,.32);border-radius:8px;pointer-events:none}
.pch-half{position:absolute;left:6px;right:6px;top:50%;border-top:1.5px solid rgba(255,255,255,.32)}
.pch-circle{position:absolute;left:50%;top:50%;width:24%;aspect-ratio:1;transform:translate(-50%,-50%);border:1.5px solid rgba(255,255,255,.32);border-radius:50%}
.pch-box{position:absolute;left:24%;right:24%;height:10%;border:1.5px solid rgba(255,255,255,.26)}
.pch-box.is-top{top:6px;border-top:0}
.pch-box.is-bot{bottom:6px;border-bottom:0}
.pch-p{position:absolute;left:var(--x);top:var(--y);transform:translate(-50%,-50%);width:19%;text-align:center;display:grid;justify-items:center;gap:3px}
.pch-av{position:relative;width:clamp(30px,8.6vw,42px);aspect-ratio:1;border-radius:50%;background:var(--tc,#0b6b45);display:grid;place-items:center;
  color:#fff;font-size:11.5px;font-weight:700;letter-spacing:.02em;box-shadow:0 1px 3px rgba(0,0,0,.35);border:1.5px solid rgba(255,255,255,.75)}
.pch-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:top center;background:var(--tc,#0b6b45)}
.pch-num{position:absolute;bottom:-2px;inset-inline-end:-3px;font-size:9px;font-weight:700;color:#0c1512;background:#fff;border-radius:6px;padding:0 3px;line-height:1.4;box-shadow:0 1px 2px rgba(0,0,0,.25)}
.pch-n{font-size:10px;font-weight:600;color:#fff;line-height:1.2;max-width:100%;overflow:hidden;text-shadow:0 1px 2px rgba(0,0,0,.6);white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word}
.xi-lat{font-size:.82em;font-weight:400;opacity:.62;margin-inline-start:.4em;direction:ltr;unicode-bidi:isolate}
</style>`;

function renderPitchBoard(team, lu, esc) {
  const lay = pitchLayout(lu);
  if (!lay) return '';
  const tint = teamTint(team.id, team.name);
  const chip = (p, x, y) => {
    const num = p.shirt !== null && p.shirt !== undefined ? `<span class="pch-num">${esc(String(p.shirt))}</span>` : '';
    const img = p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" onerror="this.remove()">` : '';
    return `<div class="pch-p" style="--x:${x}%;--y:${y}%;--tc:${tint}">
      <span class="pch-av"><span>${esc(initialsOf(p))}</span>${img}${num}</span>
      <span class="pch-n"><bdi>${esc(p.name_ar || p.name)}</bdi></span>
    </div>`;
  };
  const rows = lay.rows;
  const n = rows.length;
  const yFor = (i) => (n === 1 ? 62 : 30 + (i * 58) / (n - 1));
  const chips = [chip(lay.gk, 50, 8)];
  rows.forEach((row, i) => {
    row.forEach((p, j) => {
      const raw = ((j + 0.5) / row.length) * 100;
      chips.push(chip(p, Math.min(88, Math.max(12, raw)), yFor(i)));
    });
  });
  return `<div class="pch-wrap">
    <div class="pch-field" role="img" aria-label="تشكيل ${esc(team.name)} ${esc(lu.formation || '')}">
      <div class="pch-line"></div><div class="pch-half"></div><div class="pch-circle"></div>
      <div class="pch-box is-top"></div><div class="pch-box is-bot"></div>
      ${chips.join('\n')}
    </div>
  </div>`;
}

function teamLineupBlock(side, team, lu, esc) {
  const isHome = side === 'home';
  const teamObj = isHome ? null : null;
  const starters = (lu && lu.starters) || [];
  const coach = lu && lu.coach;
  const formation = lu && lu.formation;
  const board = starters.length === 11 ? renderPitchBoard(team, lu, esc) : '';
  const list = board
    ? ''
    : (starters.length
      ? `<ol class="xi-list">${starters.map((p) => playerRow(p, esc)).join('')}</ol>`
      : '<p class="xi-none">لم يُعلن التشكيل بعد.</p>');
  const bench = lu && lu.bench && lu.bench.length
    ? `<details class="xi-more"><summary>البدلاء (${lu.bench.length})</summary><ol class="xi-list is-bench">${lu.bench.map((p) => playerRow(p, esc)).join('')}</ol></details>`
    : '';
  return `<div class="xi-team">
    <div class="xi-top">${team.crestHtml}<span class="xi-tn">${esc(team.name)}</span>${formationChip(formation, esc)}</div>
    ${board || list}
    ${bench}
    ${coach ? `<p class="xi-coach">المدرب: ${pName(coach, esc)}</p>` : ''}
  </div>`;
}

export function renderLineups(detail, m, esc, crest) {
  const lu = detail.lineups;
  const prev = detail.previous_lineups;
  // المصدر بيرجع status='confirmed' لتشكيل متوقع كمان (12 ديسمبر: 22 لاعب على الملعب
  // 4 ساعات قبل الضربة، والتشكيل اتغير بين بناءين). فالحكم مش على status لوحده:
  // مفيش تشكيل رسمي قبل صافرة البداية. لو المصدر قال confirmed والمباراة ما بدأتش،
  // الصفحة بتقول «متوقع» وما بتقولش «رسمي» أبدًا.
  const kick = m && (m.kickoff_utc || m.kickoff);
  const kickMs = kick ? new Date(kick).getTime() : NaN;
  const started = Boolean(m && (m.state === 'finished' || m.state === 'live')) ||
    (Number.isFinite(kickMs) && Date.now() >= kickMs);
  const sourceConfirmed = Boolean(lu && lu.status === 'confirmed');
  const confirmed = sourceConfirmed && started;
  const predicted = sourceConfirmed && !started;
  const prevSides = prev && prev.sides ? prev.sides : [];
  const hasPrev = prevSides.length > 0;
  const injuriesHome = (lu && lu.teams.find((t) => t.side === 'home')) || null;
  const injuriesAway = (lu && lu.teams.find((t) => t.side === 'away')) || null;

  if (!confirmed && !predicted && !hasPrev && !(injuriesHome || injuriesAway)) return '';

  const teamOf = (side) => ({
    id: side === 'home' ? (m.home.id || m.home.name_en || m.home.name) : (m.away.id || m.away.name_en || m.away.name),
    name: side === 'home' ? m.home.name : m.away.name,
    crestHtml: crest(side === 'home' ? m.home : m.away, 22)
  });

  let head;
  let body;
  if (confirmed) {
    head = '<h2 id="lineups-h">التشكيل الرسمي</h2><span class="sec-n">التشكيل الرسمي</span>';
    body = `${PITCH_CSS}<div class="xi-grid is-pitch">
      ${teamLineupBlock('home', teamOf('home'), lu.teams.find((t) => t.side === 'home'), esc)}
      ${teamLineupBlock('away', teamOf('away'), lu.teams.find((t) => t.side === 'away'), esc)}
    </div>`;
  } else if (predicted) {
    head = '<h2 id="lineups-h">التشكيل المتوقع</h2><span class="sec-n">مش رسمي لسه</span>';
    body = `<p class="sec-note">التشكيل الرسمي لسه ما نزلش. اللي تحت تشكيل متوقع، وبيبقى رسمي لما المباراة تبدأ.</p>
    ${PITCH_CSS}<div class="xi-grid is-pitch">
      ${teamLineupBlock('home', teamOf('home'), lu.teams.find((t) => t.side === 'home'), esc)}
      ${teamLineupBlock('away', teamOf('away'), lu.teams.find((t) => t.side === 'away'), esc)}
    </div>`;
  } else if (hasPrev) {
    const homePrev = prevSides.find((s) => s.side === 'home');
    const awayPrev = prevSides.find((s) => s.side === 'away');
    const fromLabel = (s) => {
      if (!s || !s.from) return '';
      const date = s.from.kickoff_utc ? new Date(s.from.kickoff_utc) : null;
      const when = date ? new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long' }).format(date) : '';
      return `مباراة ${esc(s.from.opponent || '')}${when ? ` · ${esc(when)}` : ''}`;
    };
    head = '<h2 id="lineups-h">التشكيل الأخير</h2><span class="sec-n">ليس تشكيلًا متوقعًا</span>';
    body = `<p class="sec-note">التشكيل الرسمي للمباراة لم يُعلن بعد. المعروض هو التشكيل الذي بدأ به كل فريق مباراته السابقة، وليس توقعًا للتشكيل.</p>
    <div class="xi-grid">
      <div class="xi-team">
        <div class="xi-top">${teamOf('home').crestHtml}<span class="xi-tn">${esc(teamOf('home').name)}</span>${formationChip(homePrev && homePrev.formation, esc)}</div>
        <p class="xi-from">${fromLabel(homePrev)}</p>
        ${homePrev ? `<ol class="xi-list">${homePrev.starters.map((p) => playerRow(p, esc)).join('')}</ol>` : '<p class="xi-none">غير متاح.</p>'}
      </div>
      <div class="xi-team">
        <div class="xi-top">${teamOf('away').crestHtml}<span class="xi-tn">${esc(teamOf('away').name)}</span>${formationChip(awayPrev && awayPrev.formation, esc)}</div>
        <p class="xi-from">${fromLabel(awayPrev)}</p>
        ${awayPrev ? `<ol class="xi-list">${awayPrev.starters.map((p) => playerRow(p, esc)).join('')}</ol>` : '<p class="xi-none">غير متاح.</p>'}
      </div>
    </div>`;
  } else {
    head = '<h2 id="lineups-h">التشكيل</h2><span class="sec-n">لم يُعلن بعد</span>';
    body = '<p class="sec-note">لم يُعلن التشكيل الرسمي بعد، ولا يوجد تشكيل سابق مسجّل لهذين الفريقين.</p>';
  }

  const unavailableBlock = (luTeam, team) => {
    if (!luTeam || !luTeam.unavailable || !luTeam.unavailable.length) return '';
    const items = luTeam.unavailable.map((p) => { const rs = arInjuryReason(p.reason); const rt = arReturnLabel(p.return_label); return `<li>${pName(p, esc)}${rs ? `<span class="inj-r">${esc(rs)}</span>` : ''}${rt ? `<span class="inj-d">العودة: ${esc(rt)}</span>` : ''}</li>`; }).join('');
    return `<div class="inj-team"><h4>${esc(team.name)} <span class="sec-n">${luTeam.unavailable.length}</span></h4><ul class="inj-list">${items}</ul></div>`;
  };
  const inj = (injuriesHome && injuriesHome.unavailable.length) || (injuriesAway && injuriesAway.unavailable.length)
    ? `<div class="inj"><h3>غيابات وإصابات</h3><div class="inj-grid">
      ${unavailableBlock(injuriesHome, m.home)}
      ${unavailableBlock(injuriesAway, m.away)}
    </div></div>`
    : '';

  return `<section class="sec" id="lineups" aria-labelledby="lineups-h">
  <div class="sec-h">${head}</div>
  ${body}
  ${inj}
</section>`;
}

// -------------------------------- التقييمات --------------------------------
export function renderRatings(detail, m, esc, crest) {
  const lu = detail.lineups;
  if (!lu || lu.status !== 'confirmed') return '';
  const rateOf = (t) => (t.starters || []).filter((p) => typeof p.rate === 'number' && p.rate > 0);
  const home = lu.teams.find((t) => t.side === 'home');
  const away = lu.teams.find((t) => t.side === 'away');
  if (!home || !away) return '';
  const hr = rateOf(home);
  const ar = rateOf(away);
  if (!hr.length && !ar.length) return '';

  const block = (team, list, side) => {
    const sorted = [...list].sort((a, b) => b.rate - a.rate);
    const best = sorted[0];
    return `<div class="rt-team">
      <div class="xi-top">${crest(side === 'home' ? m.home : m.away, 22)}<span class="xi-tn">${esc(team.name)}</span>${best ? `<span class="chip is-best">أعلى تقييم ${esc(best.rate.toFixed(1))}</span>` : ''}</div>
      <ol class="rt-list">${sorted.map((p) => `<li class="rt-r${best && p.id === best.id ? ' is-best' : ''}">
        <span class="rt-nm">${pName(p, esc)}</span>
        <span class="rt-bar"><span style="width:${Math.max(0, Math.min(100, (p.rate / 10) * 100))}%"></span></span>
        <span class="rt-v">${esc(p.rate.toFixed(1))}</span>
      </li>`).join('')}</ol>
    </div>`;
  };

  return `<section class="sec" id="ratings" aria-labelledby="ratings-h">
  <div class="sec-h"><h2 id="ratings-h">تقييمات اللاعبين</h2><span class="sec-n">من ١٠</span></div>
  <div class="rt-grid">
    ${block(m.home, hr, 'home')}
    ${block(m.away, ar, 'away')}
  </div>
</section>`;
}

// --------------------------- ملخص المباراة بالأرقام ---------------------------
function formOf(teamId, fixtures, limit = 5) {
  const rows = fixtures
    .filter((x) => x.state === 'finished' && x.score && (x.home.id === teamId || x.away.id === teamId))
    .sort((a, b) => b.kickoff_utc.localeCompare(a.kickoff_utc))
    .slice(0, limit)
    .map((x) => {
      const isHome = x.home.id === teamId;
      const own = isHome ? x.score.home : x.score.away;
      const opp = isHome ? x.score.away : x.score.home;
      return own > opp ? 'W' : own < opp ? 'L' : 'D';
    });
  return rows;
}

const FORM_AR = { W: 'ف', D: 'ت', L: 'خ' };

export function renderSummary(detail, m, esc, fixtures) {
  const info = detail.info || {};
  const lu = detail.lineups;
  const items = [];

  const vn = arOrBlank(info.venue); if (vn) items.push(`<div class="sm-i"><dt>الملعب</dt><dd><bdi>${esc(vn)}</bdi>${arOrBlank(info.city) ? ` · ${esc(arOrBlank(info.city))}` : ''}${info.spectators ? ` · الحضور ${esc(String(info.spectators))}` : ''}</dd></div>`);
  if (info.referee) items.push(`<div class="sm-i"><dt>الحكم</dt><dd><bdi>${esc(info.referee_ar || info.referee)}</bdi>${arOrBlank(info.referee_country) ? ` · ${esc(arOrBlank(info.referee_country))}` : ''}</dd></div>`);

  const formHome = formOf(m.home.id, fixtures);
  const formAway = formOf(m.away.id, fixtures);
  const formRow = (team, form) => `<span class="fm-team"><bdi>${esc(team.name)}</bdi><span class="fm">${form.length ? form.map((r) => `<i class="fm-${r}" title="${FORM_AR[r]}">${FORM_AR[r]}</i>`).join('') : '<span class="muted">لا نتائج مسجّلة</span>'}</span></span>`;
  if (formHome.length || formAway.length) {
    items.push(`<div class="sm-i"><dt>آخر النتائج</dt><dd class="fm-row">${formRow(m.home, formHome)}${formRow(m.away, formAway)}</dd></div>`);
  }

  const injOf = (side) => {
    const t = lu && lu.teams.find((x) => x.side === side);
    return (t && t.unavailable) || [];
  };
  const injHome = injOf('home');
  const injAway = injOf('away');
  const injList = (team, list) => {
    if (!list.length) return '';
    const names = list.slice(0, 3).map((p) => `<bdi>${esc(p.name)}</bdi>`).join('، ');
    return `<span class="fm-team"><bdi>${esc(team.name)}</bdi><span class="muted">${names}${list.length > 3 ? ` و<bdi>${list.length - 3}</bdi> غيرهم` : ''}</span></span>`;
  };
  if (injHome.length || injAway.length) {
    items.push(`<div class="sm-i"><dt>غيابات</dt><dd class="fm-row">${injList(m.home, injHome)}${injList(m.away, injAway)}</dd></div>`);
  }

  const formLu = lu && lu.status === 'confirmed' ? lu : null;
  const prev = detail.previous_lineups && detail.previous_lineups.sides;
  const formations = [];
  if (formLu) {
    for (const side of ['home', 'away']) {
      const t = formLu.teams.find((x) => x.side === side);
      if (t && t.formation) formations.push(`${side === 'home' ? esc(m.home.name) : esc(m.away.name)} <bdi dir="ltr">${esc(t.formation)}</bdi>`);
    }
    if (formations.length) items.push(`<div class="sm-i"><dt>الخطة</dt><dd>${formations.join(' · ')}</dd></div>`);
  } else if (prev && prev.length) {
    const parts = prev.filter((s) => s.formation).map((s) => `${s.side === 'home' ? esc(m.home.name) : esc(m.away.name)} <bdi dir="ltr">${esc(s.formation)}</bdi> (المباراة السابقة)`);
    if (parts.length) items.push(`<div class="sm-i"><dt>الخطة</dt><dd>${parts.join(' · ')}</dd></div>`);
  }

  const scorers = (detail.incidents || []).filter((e) => ['goal', 'penalty_goal', 'own_goal'].includes(e.type));
  if (scorers.length) {
    const bySide = { home: [], away: [] };
    for (const s of scorers) bySide[s.side].push(`${esc(s.player ? (s.player.name_ar || s.player.name) : '')} ${esc(minuteLabel(s.minute, s.extra))}${s.type === 'own_goal' ? ' (عكسي)' : ''}${s.type === 'penalty_goal' ? ' (ج)' : ''}`);
    const row = (team, list) => list.length ? `<span class="fm-team"><bdi>${esc(team.name)}</bdi><span class="muted">${list.join('، ')}</span></span>` : '';
    items.push(`<div class="sm-i"><dt>الأهداف</dt><dd class="fm-row">${row(m.home, bySide.home)}${row(m.away, bySide.away)}</dd></div>`);
  }

  if (!items.length) return '';

  return `<section class="sec sec-sum" id="summary" aria-labelledby="summary-h">
  <div class="sec-h"><h2 id="summary-h">ملخص المباراة بالأرقام</h2></div>
  <dl class="sm">${items.join('')}</dl>
</section>`;
}

// ------------------------------ شريط أقسام ------------------------------
export function renderSectionNav(detail, m, esc) {
  const items = [];
  if ((detail.incidents || []).length) items.push(['#events', 'الأحداث']);
  if (detail.statistics) items.push(['#stats', 'الإحصائيات']);
  if (detail.lineups || detail.previous_lineups) items.push(['#lineups', 'التشكيل']);
  const hasRate = detail.lineups && detail.lineups.status === 'confirmed' &&
    detail.lineups.teams.some((t) => (t.starters || []).some((p) => typeof p.rate === 'number' && p.rate > 0));
  if (hasRate) items.push(['#ratings', 'التقييمات']);
  if (!items.length) return '';
  return `<nav class="sec-nav" aria-label="أقسام المباراة">${items.map(([href, label]) => `<a href="${href}">${esc(label)}</a>`).join('')}</nav>`;
}
