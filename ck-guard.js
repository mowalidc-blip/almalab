/* Blocks ad and analytics requests for a visitor who chose Reject.
   assets/consent.js registers this worker only when the stored choice is 'no' and
   unregisters it for everyone else, so an accepted visitor is never touched.
   Nothing here runs on the server: a blocked request never leaves the browser. */
var BLOCK = [
  /(^|\.)bauval\.org$/i,
  /(^|\.)adsterra\.com$/i,
  /(^|\.)cloudflareinsights\.com$/i,
  /(^|\.)highperformanceformat\.com$/i,
  /(^|\.)profitableratecpm\.com$/i
];

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', function (e) {
  var u;
  try { u = new URL(e.request.url); } catch (err) { return; }
  for (var i = 0; i < BLOCK.length; i++) {
    if (BLOCK[i].test(u.hostname)) {
      e.respondWith(new Response('', { status: 204, statusText: 'No Content' }));
      return;
    }
  }
});
