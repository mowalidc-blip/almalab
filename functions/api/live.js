// ============================================================================
// /api/live — حالة مباريات جارية (نتيجة ودقيقة) لصفحات الموقع
// ----------------------------------------------------------------------------
// صفحة المباراة بتنادي الدالة دي كل نصف دقيقة وهي مفتوحة على مباراة جارية،
// بدل ما تعمل ريفريش كامل. مفيش مفاتيح ولا حساب، والكاش قصير جدًا.
// Pages Function — نفس مسار /api/live
// ============================================================================

const PROVIDER = 'https://prod-cdn-public-api.lsmedia1.com/v1/api/app';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function classify(eps) {
  const s = String(eps || '').trim();
  const live = /^(\d+)(?:\+(\d+))?'$/.exec(s);
  if (live) return { state: 'live', minute: live[2] ? `${live[1]}+${live[2]}` : Number(live[1]) };
  const k = s.toLowerCase().replace(/\.$/, '');
  if (['ft', 'aet', 'ap', 'pen'].includes(k)) return { state: 'finished' };
  if (k === 'ht') return { state: 'live', label: 'HT' };
  if (k === 'ns') return { state: 'upcoming' };
  if (['postp', 'canc', 'aband'].includes(k)) return { state: k };
  return { state: 'unknown' };
}

export async function onRequest(context) {
  const params = new URL(context.request.url).searchParams;
  const ids = String(params.get('ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4,12}$/.test(s))
    .slice(0, 20);

  if (!ids.length) {
    return new Response(JSON.stringify({ error: 'bad_ids' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, max-age=0' }
    });
  }

  const out = {};
  await Promise.all(ids.map(async (id) => {
    try {
      const r = await fetch(`${PROVIDER}/scoreboard/soccer/${id}?countryCode=EG&locale=en`, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(6000)
      });
      if (!r.ok) return;
      const d = await r.json();
      const st = classify(d.Eps);
      const h = Number(d.Tr1);
      const a = Number(d.Tr2);
      out[id] = {
        state: st.state,
        minute: st.minute ?? null,
        label: st.label || null,
        score: Number.isFinite(h) && Number.isFinite(a) ? { home: h, away: a } : null
      };
    } catch {}
  }));

  // مفيش كاش خالص: لو الـ CDN رجّع نسخة أقدم من اللي المستخدم شايفها،
  // النتيجة والدقيقة بيرجعوا لورا قدام عينه. الحداثة أهم من التوفير هنا.
  return new Response(JSON.stringify({ matches: out, at: new Date().toISOString() }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'CDN-Cache-Control': 'no-store'
    }
  });
}
