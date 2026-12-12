// ============================================================================
// /api/predict — توقعات الزوار لنتيجة المباراة
// ----------------------------------------------------------------------------
// صفحة المباراة بترسم قسم "توقّع النتيجة" وبتنادي الدالة دي بـ assets/predict.js.
// الأرقام اللي بتظهر كلها أصوات زوار حقيقية: مفيش موديل ولا نتيجة متوقعة
// محسوبة هنا، والقسم بيقول للمستخدم إنه توقع مش أكتر.
//
// الاتفاق مع الواجهة (مش هيتغير):
//   GET  /api/predict?match=<id>  -> {counts:{H,D,A}, total, myPick, status,
//                                     kickoff, result, myCorrect, pct, correct}
//   POST /api/predict {match,pick} -> نفس الشكل، و409 لو المباراة بدأت
//   503 -> التوقعات مش مفعّلة (مفيش مخزن مربوط بالمشروع)
//
// التخزين: KV binding اسمه PREDICT، مفتاح لكل مصوّت (v:<match>:<id>) عشان
// مفيش عدّاد ذرّي في KV. الصوت الواحد بيتكتب مرة وبيتقرأ في العدّ.
// Pages Function — نفس مسار /api/predict
// ============================================================================

const KEY_PREFIX = 'v';
const TTL_SECONDS = 180 * 24 * 3600;
const COOKIE = 'pred_id';
const PICK_RE = /^[HDA]$/;
const MATCH_RE = /^\d{4,12}$/;

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, max-age=0',
  'CDN-Cache-Control': 'no-store'
};

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function readCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

// بيانات المباريات اللي البناء بيكتبها في الموقع. الكاش في الذاكرة دقيقة واحدة:
// كفاية إن القفل والنتيجة يبقوا محدّثين، وبيوفّر قراءة الملف مع كل طلب.
let fixturesCache = { at: 0, byId: null };

async function matchInfo(url, id) {
  const now = Date.now();
  if (!fixturesCache.byId || now - fixturesCache.at > 60_000) {
    const res = await fetch(new URL('/data/fixtures.json', url), { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('fixtures ' + res.status);
    const data = await res.json();
    const byId = {};
    for (const m of data.matches || []) byId[String(m.id)] = m;
    fixturesCache = { at: now, byId };
  }
  return fixturesCache.byId[id] || null;
}

function resultOf(m) {
  const h = m && m.score ? Number(m.score.home) : NaN;
  const a = m && m.score ? Number(m.score.away) : NaN;
  if (!Number.isFinite(h) || !Number.isFinite(a)) return '';
  return h > a ? 'H' : h < a ? 'A' : 'D';
}

function isLocked(m) {
  if (!m) return false;
  if (['live', 'finished'].includes(String(m.state || ''))) return true;
  const t = Date.parse(m.kickoff_utc || '');
  return Number.isFinite(t) && t <= Date.now();
}

async function tally(kv, match) {
  const counts = { H: 0, D: 0, A: 0 };
  const picks = [];
  let cursor;
  for (let page = 0; page < 10; page++) {
    const list = await kv.list({ prefix: `${KEY_PREFIX}:${match}:`, cursor });
    for (const key of list.keys) {
      const value = await kv.get(key.name);
      const pick = String(value || '').trim().slice(0, 1);
      if (PICK_RE.test(pick)) { counts[pick] += 1; picks.push({ id: key.name.split(':').pop(), pick }); }
    }
    if (list.list_complete) break;
    cursor = list.cursor;
  }
  return { counts, picks, total: counts.H + counts.D + counts.A };
}

async function payloadFor(context, match, voterId) {
  const { request, env } = context;
  const kv = env.PREDICT;
  const url = new URL(request.url);
  let info = null;
  try { info = await matchInfo(url, match); } catch {}
  const { counts, picks, total } = await tally(kv, match);
  const mine = voterId ? picks.find((p) => p.id === voterId) : null;
  const result = resultOf(info);
  const out = {
    match,
    counts,
    total,
    myPick: mine ? mine.pick : null,
    status: info ? String(info.state || '') : '',
    kickoff: info ? info.kickoff_utc || '' : '',
    result: result || null
  };
  if (result && total) {
    const correct = picks.filter((p) => p.pick === result).length;
    out.correct = correct;
    out.pct = Math.round((correct / total) * 100);
    if (out.myPick) out.myCorrect = out.myPick === result;
  }
  return out;
}

export async function onRequest(context) {
  const { request, env } = context;
  const kv = env.PREDICT;
  // مفيش مخزن مربوط بالمشروع: بنقولها صريحة بدل ما نخترع أرقام.
  if (!kv) return json({ error: 'predict_disabled' }, 503);

  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  let voterId = readCookie(request, COOKIE);
  let setCookie = null;

  try {
    if (method === 'GET') {
      const match = String(url.searchParams.get('match') || '').trim();
      if (!MATCH_RE.test(match)) return json({ error: 'bad_match' }, 400);
      return json(await payloadFor(context, match, voterId));
    }

    if (method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'bad_json' }, 400); }
      const match = String(body && body.match || '').trim();
      const pick = String(body && body.pick || '').trim().toUpperCase();
      if (!MATCH_RE.test(match) || !PICK_RE.test(pick)) return json({ error: 'bad_request' }, 400);

      let info = null;
      try { info = await matchInfo(url, match); } catch {}
      if (isLocked(info)) return json({ error: 'locked' }, 409);

      if (!voterId || !/^[a-f0-9-]{16,40}$/i.test(voterId)) {
        voterId = crypto.randomUUID();
        setCookie = `${COOKIE}=${voterId}; Path=/; Max-Age=${TTL_SECONDS}; HttpOnly; SameSite=Lax; Secure`;
      }
      await kv.put(`${KEY_PREFIX}:${match}:${voterId}`, pick, { expirationTtl: TTL_SECONDS });
      const body2 = await payloadFor(context, match, voterId);
      // KV بيأخّر ظهور الكتابة في القائمة لحد دقيقة تقريبًا، فالمصوّت نفسه ما كانش
      // هيشوف صوته في الرد. بنحسب صوته في الرد ده بس، والقائمة بتلحقه بعد شوية.
      if (!body2.myPick) {
        body2.counts[pick] += 1;
        body2.total += 1;
        body2.myPick = pick;
      }
      return json(body2, 200, setCookie ? { 'Set-Cookie': setCookie } : {});
    }

    return json({ error: 'method_not_allowed' }, 405);
  } catch (e) {
    return json({ error: 'server_error' }, 500);
  }
}
