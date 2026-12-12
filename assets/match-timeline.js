/* ============================================================================
   أحداث الماتش: أهداف، كروت، تبديلات، وقرارات الفار — من نقطة نهاية الـWorker.
   ----------------------------------------------------------------------------
   العقد المتوقع من /api/events?match=<id>:
     { "match": "1793653",
       "events": [ { "minute": "54", "type": "VAR Penalty Cancelled",
                     "player": "M. Mamdouh", "assist": "", "side": "home" } ] }
   • مفيش أحداث أو الرد فاضي → القسم ما بيتحطش خالص (مفيش صندوق فاضي).
   • الترتيب بالدقيقة تصاعدي، والدقيقة ممكن تكون "45+1".
   • أسماء اللاعبين بتيجي إنجليزي من المصدر؛ بنعرضها زي ما هي لحد ما خريطة
     الأسماء العربية تبقى فوق حد الـ90% للنادي.
   ========================================================================== */
(function () {
  'use strict';
  // بعض الصفحات (المنتهية واللايف) مش عليها data-match، فالمصدر الأول هو المسار.
  var fromPath = (location.pathname.match(/\/match\/(\d+)/) || [])[1] || null;
  var host = document.querySelector('[data-match]');
  var matchId = fromPath || (host && host.getAttribute('data-match')) || null;
  if (!matchId) return;

  // أسماء الفريقين من ترويسة الصفحة: الأول أصحاب الأرض والتاني الضيوف.
  var names = [].slice.call(document.querySelectorAll('.faceoff .fteam .fn')).map(function (n) {
    return n.textContent.replace(/\s+/g, ' ').trim();
  });
  var SIDE = { home: names[0] || 'أصحاب الأرض', away: names[1] || 'الضيوف' };

  var LABELS = {
    'Goal': 'هدف',
    'Own Goal': 'هدف عكسي',
    'Penalty': 'هدف من ركلة جزاء',
    'Missed Penalty': 'ركلة جزاء مهدرة',
    'Yellow Card': 'كارت أصفر',
    'Red Card': 'كارت أحمر',
    'Substitution': 'تبديل',
    'VAR Goal Confirmed': 'هدف مؤكد بالفار',
    'VAR Goal Cancelled': 'هدف ملغي بالفار',
    'VAR Goal Cancelled - Offside': 'هدف ملغي بداعي التسلل',
    'VAR Penalty': 'ركلة جزاء بالفار',
    'VAR Penalty Cancelled': 'ركلة جزاء ملغاة بالفار'
  };
  var KIND = {
    'Goal': 'goal', 'Own Goal': 'own', 'Penalty': 'goal', 'Missed Penalty': 'miss',
    'Yellow Card': 'yellow', 'Red Card': 'red', 'Substitution': 'sub',
    'VAR Goal Confirmed': 'var', 'VAR Goal Cancelled': 'var',
    'VAR Goal Cancelled - Offside': 'var', 'VAR Penalty': 'var', 'VAR Penalty Cancelled': 'var'
  };

  var css =
    '.tl-sec{margin-top:18px}' +
    '.tl-list{list-style:none;margin:10px 0 0;padding:0}' +
    '.tl-row{display:flex;align-items:flex-start;gap:10px;padding:9px 0;border-top:1px solid var(--line,#eee)}' +
    '.tl-min{flex:0 0 46px;font-weight:700;font-size:13px;text-align:center;border-radius:8px;' +
    'padding:3px 0;background:var(--chip,#f2f2f2)}' +
    '.tl-body{flex:1 1 auto;min-width:0}' +
    '.tl-t{font-size:14px;font-weight:600}' +
    '.tl-p{font-size:12.5px;opacity:.8;margin-top:2px}' +
    '.tl-side{font-size:11.5px;opacity:.6}' +
    '.tl-k-goal .tl-min{background:#0b6b45;color:#fff}' +
    '.tl-k-red .tl-min{background:#a12b2b;color:#fff}' +
    '.tl-k-yellow .tl-min{background:#e0b400;color:#231f00}' +
    '.tl-k-var .tl-min{background:#3a3a3a;color:#fff}' +
    '.tl-team{font-size:13.5px;font-weight:700;margin:14px 0 0;opacity:.85}';

  function render(events) {
    var list = events.filter(function (e) { return e && e.type && LABELS[e.type]; });
    if (!list.length) return;
    list.sort(function (a, b) {
      var ma = parseInt(String(a.minute || '0').replace(/[^0-9].*$/, ''), 10) || 0;
      var mb = parseInt(String(b.minute || '0').replace(/[^0-9].*$/, ''), 10) || 0;
      return ma - mb;
    });

    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    var sec = document.createElement('section');
    sec.className = 'sec tl-sec';
    sec.setAttribute('aria-labelledby', 'tl-h');
    var html = '<div class="sec-h"><h2 id="tl-h">أحداث الماتش</h2>' +
      '<span class="sec-n">بالدقيقة</span></div>';

    var groups = [['home', list.filter(function (e) { return e.side === 'home'; })],
                  ['away', list.filter(function (e) { return e.side === 'away'; })],
                  ['', list.filter(function (e) { return e.side !== 'home' && e.side !== 'away'; })]];
    for (var g = 0; g < groups.length; g++) {
      var side = groups[g][0], rows = groups[g][1];
      if (!rows.length) continue;
      if (side) html += '<h3 class="tl-team">' + esc(SIDE[side]) + '</h3>';
      html += '<ul class="tl-list">';
      for (var i = 0; i < rows.length; i++) {
        var e = rows[i];
        var kind = KIND[e.type] || 'other';
        var who = e.player ? '<div class="tl-p">' + esc(e.player) +
          (e.assist ? ' <span class="tl-side">(صناعة: ' + esc(e.assist) + ')</span>' : '') + '</div>' : '';
        html += '<li class="tl-row tl-k-' + kind + '">' +
          '<span class="tl-min">' + esc(String(e.minute || '')) + "'</span>" +
          '<div class="tl-body"><div class="tl-t">' + esc(LABELS[e.type]) + '</div>' + who + '</div></li>';
      }
      html += '</ul>';
    }
    sec.innerHTML = html;

    var anchor = document.getElementById('lineups') || document.getElementById('events');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(sec, anchor.nextSibling);
    else {
      var main = document.querySelector('main') || document.body;
      main.appendChild(sec);
    }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  fetch('/api/events?match=' + encodeURIComponent(matchId), { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { if (j && j.events && j.events.length) render(j.events); })
    .catch(function () { /* مفيش أحداث → مفيش قسم */ });
})();
