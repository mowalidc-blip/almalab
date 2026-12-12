// ============================================================================
// /api/events — بروكسي لـWorker الأحداث (نفس الأصل، فمفيش CORS ولا مشاكل كوكيز).
// المفتاح بتاع المصدر عايش في الـWorker، ومش بيوصل للموقع ولا للـbuild.
// ============================================================================
const UPSTREAM = 'https://almalab-goals.mowalidc.workers.dev/api/events';

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600'
  };
  try {
    const res = await fetch(UPSTREAM + (url.search || ''), {
      headers: { Accept: 'application/json' },
      cf: { cacheTtl: 120, cacheEverything: true }
    });
    const body = await res.text();
    return new Response(body, { status: res.status, headers });
  } catch (err) {
    // الفشل بيتمنى بهدوء: الواجهة ما بتحطش قسم لو الرد مش فيه أحداث.
    return new Response(JSON.stringify({ match: null, events: [], error: 'upstream' }), { status: 502, headers });
  }
}
