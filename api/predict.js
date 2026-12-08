// ============================================================================
// /api/predict — توقع نتيجة المباراة
// ----------------------------------------------------------------------------
// دالة واحدة على Vercel. الصفحات الثابتة لا تلمس قاعدة البيانات أبدًا،
// هي بتنادي الدالة دي فقط، والدالة هي اللي بتحتفظ بمفتاح Upstash.
//
// متغيّرات البيئة المطلوبة على Vercel:
//   UPSTASH_REDIS_REST_URL
//   UPSTASH_REDIS_REST_TOKEN
// ولو مش موجودة، الدالة بترجع 503 والتوقعات بتظهر مقفولة — من غير أي رقم مزيف.
//
// التخزين: هاش لكل مباراة p:{matchId} فيه field = معرّف مجهول من كوكي،
// والقيمة H أو D أو A. مفيش اسم ولا بريد ولا IP.
// النتيجة النهائية بتتخزن في r:{matchId} أول ما المباراة تخلص (تسوية كسولة).
// ============================================================================

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const PROVIDER = 'https://prod-cdn-public-api.lsmedia1.com/v1/api/app';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const COOKIE = 'almalab_vid';
const PICKS = ['H', 'D', 'A'];

// ------------------------------- التخزين ----------------------------------
function upstash(url, token) {
  const call = async (cmd) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) throw new Error(`upstash ${res.status}`);
    const json = await res.json();
    return json.result;
  };
  return {
    kind: 'upstash',
    hgetall: async (key) => (await call(['HGETALL', key])) || [],
    hset: async (key, field, value) => call(['HSET', key, field, value]),
    get: async (key) => call(['GET', key]),
    set: async (key, value, ttl) => (ttl ? call(['SET', key, value, 'EX', ttl]) : call(['SET', key, value]))
  };
}

// متجر ملفات محلي للتطوير فقط (PREDICT_LOCAL_STORE=/tmp/predict.json)
function fileStore(file) {
  const load = () => {
    if (!existsSync(file)) return { h: {}, s: {} };
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return { h: {}, s: {} }; }
  };
  const save = (d) => writeFileSync(file, JSON.stringify(d));
  return {
    kind: 'file',
    hgetall: async (key) => {
      const d = load();
      return Object.entries(d.h[key] || {}).flat();
    },
    hset: async (key, field, value) => {
      const d = load();
      d.h[key] = d.h[key] || {};
      d.h[key][field] = value;
      save(d);
      return 1;
    },
    get: async (key) => load().s[key] ?? null,
    set: async (key, value) => {
      const d = load();
      d.s[key] = value;
      save(d);
      return 'OK';
    }
  };
}

function store() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return upstash(url.replace(/\/+$/, ''), token);
  if (process.env.PREDICT_LOCAL_STORE) return fileStore(process.env.PREDICT_LOCAL_STORE);
  return null;
}

// ------------------------------- المزود -----------------------------------
// نقرأ النتيجة من المزود عند الطلب (تسوية كسولة): لو المباراة خلصت بنخزّن
// النتيجة مرة واحدة في r:{id} وبعدها ما بنسألش تاني.
async function matchState(db, matchId) {
  const cachedResult = await db.get(`r:${matchId}`);
  if (cachedResult) return { result: cachedResult, kickoff: null, status: 'finished' };

  const res = await fetch(`${PROVIDER}/scoreboard/soccer/${matchId}?countryCode=EG&locale=en`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) return { result: null, kickoff: null, status: 'unknown' };
  const d = await res.json();
  const kickoff = d.Esd ? parseStamp(d.Esd) : null;
  const eps = String(d.Eps || '');
  const h = Number(d.Tr1);
  const a = Number(d.Tr2);
  const finished = ['FT', 'AET', 'AP', 'PEN'].includes(eps.toUpperCase()) || /^finished$/i.test(eps);
  if (finished && Number.isFinite(h) && Number.isFinite(a)) {
    const result = h > a ? 'H' : h < a ? 'A' : 'D';
    await db.set(`r:${matchId}`, result);
    return { result, kickoff, status: 'finished', score: { home: h, away: a } };
  }
  return { result: null, kickoff, status: kickoff && kickoff.getTime() <= Date.now() ? 'live' : 'upcoming', score: null };
}

function parseStamp(v) {
  const s = String(v || '');
  if (!/^\d{14}$/.test(s)) return null;
  return new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14)));
}

// -------------------------------- أدوات -----------------------------------
function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function tally(flat) {
  const counts = { H: 0, D: 0, A: 0 };
  for (let i = 0; i < flat.length; i += 2) {
    const pick = flat[i + 1];
    if (PICKS.includes(pick)) counts[pick] += 1;
  }
  return counts;
}

function visitorId(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  let vid = cookies[COOKIE];
  if (vid && /^[a-f0-9]{24}$/.test(vid)) return vid;
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  vid = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const secure = process.env.VERCEL ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${vid}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}`);
  return vid;
}

function payload(state, counts, myPick) {
  const settled = counts.H + counts.D + counts.A;
  const correct = state.result ? counts[state.result] : null;
  return {
    match: state.matchId,
    status: state.status,
    kickoff: state.kickoff ? state.kickoff.toISOString() : null,
    result: state.result,
    score: state.score || null,
    counts,
    total: settled,
    correct,
    pct: state.result && settled ? Math.round((correct / settled) * 100) : null,
    myPick: myPick || null,
    myCorrect: state.result && myPick ? myPick === state.result : null
  };
}

// -------------------------------- الدالة ----------------------------------
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const db = store();
  if (!db) {
    res.status(503).json({ error: 'not_configured', message: 'التوقعات غير مفعّلة على هذا النشر بعد.' });
    return;
  }

  const matchId = String((req.method === 'GET' ? req.query.match : (req.body && req.body.match)) || '').trim();
  if (!/^\d{4,12}$/.test(matchId)) {
    res.status(400).json({ error: 'bad_match' });
    return;
  }

  const vid = visitorId(req, res);
  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const pick = String(body.pick || '').toUpperCase();
      if (!PICKS.includes(pick)) {
        res.status(400).json({ error: 'bad_pick' });
        return;
      }
      const state = await matchState(db, matchId);
      state.matchId = matchId;
      if (state.status === 'finished' || (state.kickoff && state.kickoff.getTime() <= Date.now())) {
        res.status(409).json({ error: 'locked' });
        return;
      }
      await db.hset(`p:${matchId}`, vid, pick);
      const counts = tally(await db.hgetall(`p:${matchId}`));
      res.status(200).json(payload(state, counts, pick));
      return;
    }

    if (req.method === 'GET') {
      const state = await matchState(db, matchId);
      state.matchId = matchId;
      const flat = await db.hgetall(`p:${matchId}`);
      const counts = tally(flat);
      let mine = null;
      for (let i = 0; i < flat.length; i += 2) if (flat[i] === vid) mine = flat[i + 1];
      res.status(200).json(payload(state, counts, mine));
      return;
    }

    res.status(405).json({ error: 'method' });
  } catch (err) {
    res.status(500).json({ error: 'server', message: 'تعذّر تحميل التوقعات الآن.' });
  }
}
