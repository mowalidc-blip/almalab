// ============================================================================
// /api/predict-admin — المسار الإداري الوحيد: حذف أصوات مباراة.
// ----------------------------------------------------------------------------
// مقفول بسري في بيئة المشروع (PREDICT_ADMIN_SECRET). لو السري مش مضبوط أو
// مش مطابق، الرد 404 زي أي مسار مش موجود: مفيش أي إشارة إن المسار ده موجود،
// ومفيش أي عملية تتنفذ. الاستخدام: POST {match, id?} وهيدر x-admin-secret.
// بـ id بيمسح صوت واحد، من غير id بيمسح كل أصوات المباراة.
// ============================================================================

const MATCH_RE = /^\d{4,12}$/;
const ID_RE = /^[a-f0-9-]{16,40}$/i;
const PREFIX = 'v';

function notFound() {
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

export async function onRequest(context) {
  const { request, env } = context;
  const secret = env.PREDICT_ADMIN_SECRET;
  const kv = env.PREDICT;
  const given = request.headers.get('x-admin-secret') || '';
  if (!secret || !kv || request.method !== 'POST' || given !== secret) return notFound();

  let body;
  try { body = await request.json(); } catch { return notFound(); }
  const match = String(body && body.match || '').trim();
  const id = body && body.id ? String(body.id).trim() : '';
  if (!MATCH_RE.test(match)) return notFound();
  if (id && !ID_RE.test(id)) return notFound();

  const deleted = [];
  try {
    if (id) {
      const key = `${PREFIX}:${match}:${id}`;
      if (await kv.get(key)) { await kv.delete(key); deleted.push(key); }
    } else {
      let cursor;
      for (let page = 0; page < 10; page++) {
        const list = await kv.list({ prefix: `${PREFIX}:${match}:`, cursor });
        for (const key of list.keys) { await kv.delete(key.name); deleted.push(key.name); }
        if (list.list_complete) break;
        cursor = list.cursor;
      }
    }
  } catch (e) {
    return new Response(JSON.stringify({ error: 'delete_failed' }), {
      status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }

  return new Response(JSON.stringify({ match, deleted: deleted.length }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store' }
  });
}
