/* Overzicht: toont wat er in de browser is bewaard. Alles blijft op dit apparaat. */
(function () {
  'use strict';

  var V = window.Vragenlijst;
  var S = window.PsyStore;
  var root = document.getElementById('overzicht');
  if (!root) return;

  var esc = V.escapeHtml;
  var doc = null;
  var entries = [];
  var qmap = {};
  var PAGE = 10;
  var shown = 0;
  var parts = {};

  var fDay = new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
  var fShort = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short' });
  var fLong = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });
  var fTime = new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit' });

  function short(s, n) {
    s = String(s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1).trim() + '…' : s;
  }
  function num(n) { return String(Math.round(n * 10) / 10).replace('.', ','); }

  function boot() {
    fetch('data/vragenlijst.txt', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (t) {
        doc = V.parse(t);
        doc.items.forEach(function (it) { if (it.kind === 'question') qmap[it.id] = it; });
        parts = window.PsyScores.partIndex(V, doc);
        render();
      })
      .catch(function (err) {
        console.error(err);
        root.innerHTML = '<div class="empty-state"><p>De vragenlijst kon niet worden geladen, dus de antwoorden kunnen niet worden getoond. ' +
          'Open deze pagina via een webserver (zoals GitHub Pages).</p></div>';
      });
  }

  /* ---------- hoofdweergave ---------- */

  function render() {
    entries = S.entries();
    if (!entries.length) {
      root.innerHTML = '<div class="empty-card"><h2>Nog geen check-ins</h2><p>Zodra je je eerste check-in hebt afgerond, verschijnt hier je slaap, ' +
        'je belasting en de signalen die je opmerkte.</p><a class="btn btn-primary btn-md" href="check-in.html">Start je eerste check-in</a></div>';
      return;
    }
    root.innerHTML =
      chartHtml() +
      '<section class="panel" aria-labelledby="h-log"><div class="panel-head"><h2 id="h-log">Alle check-ins</h2>' +
        '<span class="small muted" id="log-count"></span></div><ul class="log" id="log"></ul>' +
        '<div class="log-foot"><button class="btn btn-ghost btn-sm" data-act="more" id="more">Meer check-ins laden</button>' +
        '<button class="btn btn-danger btn-sm" data-act="wipe">Alle check-ins wissen</button></div></section>' +
      '<section class="panel" aria-labelledby="h-verken"><h2 id="h-verken">Verloop per vraag</h2>' +
        '<p class="sub">Kies een vraag om te zien hoe je antwoorden zich over de tijd gedragen. Bij schaalvragen is elke stip één check-in.</p>' +
        explorerSelect() + '<div id="explorer-out" aria-live="polite"></div></section>' +
      yesPanel() +
      '<section class="panel" aria-labelledby="h-data"><h2 id="h-data">Je gegevens</h2>' +
        '<p class="sub">Je antwoorden staan alleen in deze browser, op dit apparaat. Je kunt ze downloaden om te bewaren of mee te nemen naar een gesprek.</p>' +
        '<div class="tools"><button class="btn btn-ghost btn-sm" data-act="json">Download als JSON</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="csv">Download als CSV (Excel)</button></div></section>';

    shown = Math.min(shown || PAGE, entries.length);
    drawLog();
    drawExplorer(document.getElementById('sel').value);
  }

  /* ---------- verkenner ---------- */

  function answered(id) {
    return entries.filter(function (e) { return e.answers[id] != null; });
  }

  function explorerSelect() {
    var groups = { scale: [], choice: [], open: [] };
    doc.items.forEach(function (it) {
      if (it.kind === 'question' && answered(it.id).length) groups[it.type].push(it);
    });
    var titles = { scale: 'Schalen', choice: 'Keuzes', open: 'Open antwoorden' };
    var first = null;
    var html = ['scale', 'choice', 'open'].map(function (t) {
      if (!groups[t].length) return '';
      if (!first) first = groups[t][0].id;
      return '<optgroup label="' + titles[t] + '">' + groups[t].map(function (q) {
        return '<option value="' + esc(q.id) + '">' + esc(short(q.prompt, 90)) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
    return '<label class="visually-hidden" for="sel">Vraag</label><select class="select" id="sel">' + html + '</select>';
  }

  function drawExplorer(id) {
    var q = qmap[id];
    var out = document.getElementById('explorer-out');
    if (!q) { out.innerHTML = ''; return; }
    var list = answered(id);
    if (q.type === 'scale') out.innerHTML = scaleView(q, list);
    else if (q.type === 'choice') out.innerHTML = choiceView(q, list);
    else out.innerHTML = openView(list, id);
  }

  function scaleView(q, list) {
    var pts = list.map(function (e) { return { ts: e.ts, v: Number(e.answers[q.id]) }; }).filter(function (p) { return !isNaN(p.v); });
    if (!pts.length) return '';
    var avg = pts.reduce(function (a, p) { return a + p.v; }, 0) / pts.length;
    var weekAgo = Date.now() - 7 * 86400000;
    var wk = pts.filter(function (p) { return new Date(p.ts).getTime() >= weekAgo; });
    var s = q.scale;
    var summary = '<div class="chart-sum"><span>' + pts.length + (pts.length === 1 ? ' antwoord' : ' antwoorden') + '</span>' +
      '<span>Gemiddeld: <strong>' + num(avg) + '</strong></span>' +
      (wk.length ? '<span>Laatste 7 dagen: <strong>' + num(wk.reduce(function (a, p) { return a + p.v; }, 0) / wk.length) + '</strong></span>' : '') +
      '<span>Laatste: <strong>' + pts[pts.length - 1].v + '</strong></span></div>';
    var ends = (s.minLabel || s.maxLabel) ? '<p class="small muted" style="margin-top:.5rem">' + s.min + ' = ' + esc(s.minLabel) + ' · ' + s.max + ' = ' + esc(s.maxLabel) + '</p>' : '';
    return '<div class="chart">' + lineChart(pts, s.min, s.max, q.prompt) + '</div>' + summary + ends;
  }

  function lineChart(pts, min, max, label) {
    var W = 640, H = 230, L = 34, R = 14, T = 14, B = 30;
    var iw = W - L - R, ih = H - T - B, n = pts.length;
    var X = function (i) { return n === 1 ? L + iw / 2 : L + iw * i / (n - 1); };
    var Y = function (v) { return T + ih * (1 - (v - min) / (max - min)); };
    var step = (max - min) <= 8 ? 1 : Math.ceil((max - min) / 8);
    var g = '';
    for (var v = min; v <= max; v += step) {
      g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/>' +
        '<text class="axis-t" x="' + (L - 8) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v + '</text>';
    }
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.v).toFixed(1); }).join(' ');
    var dots = pts.map(function (p, i) {
      return '<circle class="dot" cx="' + X(i).toFixed(1) + '" cy="' + Y(p.v).toFixed(1) + '" r="4"><title>' +
        esc(fShort.format(new Date(p.ts)) + ': ' + p.v) + '</title></circle>';
    }).join('');
    var xl = '<text class="axis-t" x="' + X(0) + '" y="' + (H - 8) + '" text-anchor="' + (n === 1 ? 'middle' : 'start') + '">' + fShort.format(new Date(pts[0].ts)) + '</text>';
    if (n > 1) xl += '<text class="axis-t" x="' + X(n - 1) + '" y="' + (H - 8) + '" text-anchor="end">' + fShort.format(new Date(pts[n - 1].ts)) + '</text>';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc('Verloop: ' + short(label, 80) + '. ' + n + ' antwoorden, laatste waarde ' + pts[n - 1].v + '.') + '">' +
      g + (n > 1 ? '<path class="line" d="' + d + '"/>' : '') + dots + xl + '</svg>';
  }

  function choiceView(q, list) {
    var counts = {};
    list.forEach(function (e) {
      [].concat(e.answers[q.id]).forEach(function (a) { counts[a] = (counts[a] || 0) + 1; });
    });
    var rows = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b, 'nl'); });
    var top = counts[rows[0]];
    return '<ul class="bars">' + rows.map(function (k) {
      return '<li><span>' + esc(k) + '</span><span class="bar" aria-hidden="true"><i style="width:' + Math.round(100 * counts[k] / top) + '%"></i></span><span class="n">' + counts[k] + '×</span></li>';
    }).join('') + '</ul><p class="small muted" style="margin-top:1rem">Aantal keren gekozen, in ' + list.length + (list.length === 1 ? ' check-in' : ' check-ins') + ' waarin deze vraag aan bod kwam.</p>';
  }

  function openView(list, id) {
    return '<ul class="texts">' + list.slice().reverse().map(function (e) {
      var d = new Date(e.ts);
      return '<li><time datetime="' + esc(e.ts) + '">' + esc(fDay.format(d) + ', ' + fTime.format(d)) + '</time><p>' + esc(e.answers[id]) + '</p></li>';
    }).join('') + '</ul>';
  }

  /* ---------- vaak "ja" ---------- */

  function yesPanel() {
    var rows = [];
    doc.items.forEach(function (it) {
      if (it.kind !== 'question' || it.type !== 'choice' || it.options.length !== 2) return;
      var labels = it.options.map(function (o) { return o.label.toLowerCase(); });
      if (labels.indexOf('ja') < 0 || labels.indexOf('nee') < 0) return;
      var list = answered(it.id);
      var yes = list.filter(function (e) { return String(e.answers[it.id]).toLowerCase() === 'ja'; }).length;
      if (yes) rows.push({ q: it, yes: yes, total: list.length });
    });
    if (!rows.length) return '';
    rows.sort(function (a, b) { return (b.yes / b.total) - (a.yes / a.total) || b.yes - a.yes; });
    return '<section class="panel" aria-labelledby="h-ja"><h2 id="h-ja">Waar antwoord je vaak ja op?</h2>' +
      '<p class="sub">Het aantal check-ins waarin je ‘Ja’ antwoordde, van de check-ins waarin die vraag aan bod kwam.</p>' +
      '<ul class="bars">' + rows.slice(0, 12).map(function (r) {
        return '<li><span>' + esc(short(r.q.prompt, 70)) + '</span><span class="bar" aria-hidden="true"><i style="width:' + Math.round(100 * r.yes / r.total) + '%"></i></span><span class="n">' + r.yes + '/' + r.total + '</span></li>';
      }).join('') + '</ul></section>';
  }

  /* ---------- grafiek: belasting en draagkracht ---------- */

  function scoresOf(e) { return window.PsyScores.compute(V, doc, e.answers); }

  function chartHtml() {
    var list = entries.slice(-14);
    var W = 640, H = 220, L = 30, R = 10, T = 12, B = 30, iw = W - L - R, ih = H - T - B;
    var slot = iw / list.length, bw = Math.min(46, slot * 0.6);
    var Y = function (v) { return T + ih * (1 - v / 7); };
    var g = '';
    for (var v = 0; v <= 7; v += 1) {
      g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/>' +
        '<text class="axis-t" x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v + '</text>';
    }
    var bars = '', pts = [], labels = '';
    list.forEach(function (e, i) {
      var sc = scoresOf(e), cx = L + slot * (i + 0.5);
      if (sc.belasting != null) {
        bars += '<rect class="bar-b" x="' + (cx - bw / 2).toFixed(1) + '" y="' + Y(sc.belasting).toFixed(1) + '" width="' + bw.toFixed(1) +
          '" height="' + (Y(0) - Y(sc.belasting)).toFixed(1) + '" rx="4"><title>Belasting ' + num(sc.belasting) + ' van 7</title></rect>';
      }
      if (sc.draagkracht != null) {
        pts.push([cx, Y(sc.draagkracht)]);
      }
      if (list.length <= 8 || i % Math.ceil(list.length / 7) === 0 || i === list.length - 1) {
        labels += '<text class="axis-t" x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(fShort.format(new Date(e.ts))) + '</text>';
      }
    });
    var line = pts.length > 1 ? '<path class="line-d" d="' + pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ') + '"/>' : '';
    var dots = pts.map(function (p) { return '<circle class="dot-d" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.5"/>'; }).join('');
    var last = scoresOf(list[list.length - 1]);
    return '<section class="panel" aria-labelledby="h-bel"><div class="panel-head"><h2 id="h-bel">Belasting over je laatste check-ins</h2><span class="small muted">Schaal 1 – 7</span></div>' +
      '<div class="chart"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc('Belasting en draagkracht van je laatste ' + list.length + ' check-ins. Laatste: belasting ' + num(last.belasting) + ', draagkracht ' + num(last.draagkracht) + '.') + '">' +
      g + bars + line + dots + labels + '</svg></div>' +
      '<p class="small muted" style="margin-top:.75rem">De balk toont je belasting, de stippellijn je draagkracht.</p></section>';
  }

  /* ---------- lijst met check-ins ---------- */

  function humanize(id) {
    var t = id.replace(/-/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  function entryBody(e) {
    var P = window.PsyScores.PART_NAMES;
    var groups = {};
    doc.items.forEach(function (it) {
      if (it.kind !== 'question' || e.answers[it.id] == null) return;
      var k = Math.min(parts[it.id] || 0, P.length - 1);
      (groups[k] = groups[k] || []).push(it);
    });
    return '<div class="entry-head"><p>' + esc(fLong.format(new Date(e.ts))) + '</p>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="print" data-id="' + esc(e.id) + '">Bewaar als pdf</button></div>' +
      P.map(function (name, k) {
        if (!groups[k]) return '';
        return '<div class="entry-part"><p class="kicker">' + esc(name) + '</p><dl>' + groups[k].map(function (q) {
          return '<div><dt>' + esc(humanize(q.id)) + '</dt><dd>' + esc(V.formatAnswer(q, e.answers[q.id])) + '</dd></div>';
        }).join('') + '</dl></div>';
      }).join('');
  }

  function drawLog() {
    var list = entries.slice().reverse();
    var open = {};
    [].forEach.call(document.querySelectorAll('#log details[open]'), function (d) { open[d.getAttribute('data-id')] = 1; });
    var firstRender = !document.querySelector('#log li');
    document.getElementById('log').innerHTML = list.slice(0, shown).map(function (e, i) {
      var d = new Date(e.ts), sc = scoresOf(e);
      var sleep = e.answers.Slaapduur != null ? e.answers.Slaapduur + ' uur geslapen' : null;
      var sig = sc.signalen ? sc.signalen + (sc.signalen === 1 ? ' signaal' : ' signalen') + ' benoemd' : 'geen signalen benoemd';
      return '<li><details data-id="' + esc(e.id) + '"' + ((open[e.id] || (firstRender && i === 0)) ? ' open' : '') + '><summary>' +
        '<span class="s-main"><b>' + esc(fDay.format(d) + ' · ' + fTime.format(d)) + '</b><span class="meta">' + esc([sleep, sig].filter(Boolean).join(' · ')) + '</span></span>' +
        '<span class="s-score"><span>belasting ' + num(sc.belasting) + '</span><span>draagkracht ' + num(sc.draagkracht) + '</span></span></summary>' +
        '<div class="body">' + entryBody(e) + '<div class="row-actions"><button class="btn btn-danger btn-sm" data-act="del" data-id="' + esc(e.id) + '">Verwijderen</button></div></div></details></li>';
    }).join('');
    document.getElementById('log-count').textContent = Math.min(shown, entries.length) + ' van ' + entries.length + ' zichtbaar';
    document.getElementById('more').disabled = shown >= entries.length;
  }

  /* ---------- export ---------- */

  function download(name, mime, text) {
    var blob = new Blob([text], { type: mime });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function stamp() { return S.dayKey(new Date()); }

  function exportJson() {
    download('psygonist-' + stamp() + '.json', 'application/json',
      JSON.stringify({ geexporteerd: new Date().toISOString(), checkins: entries }, null, 2));
  }

  function exportCsv() {
    var cell = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var rows = [['datum', 'tijd', 'nr_op_de_dag', 'vraag', 'vraagtekst', 'antwoord'].map(cell).join(';')];
    entries.forEach(function (e) {
      var d = new Date(e.ts);
      Object.keys(e.answers).forEach(function (id) {
        var q = qmap[id];
        rows.push([S.dayKey(e.ts), fTime.format(d), e.n, id, q ? q.prompt.replace(/\n/g, ' ') : '', V.formatAnswer(q, e.answers[id])].map(cell).join(';'));
      });
    });
    download('psygonist-' + stamp() + '.csv', 'text/csv;charset=utf-8', '\uFEFF' + rows.join('\r\n'));
  }

  /* ---------- events ---------- */

  root.addEventListener('change', function (e) { if (e.target.id === 'sel') drawExplorer(e.target.value); });
  root.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'json') exportJson();
    else if (act === 'csv') exportCsv();
    else if (act === 'more') { shown += PAGE; drawLog(); }
    else if (act === 'print') {
      var li = b.closest('li');
      if (li) li.classList.add('print-this');
      document.body.classList.add('print-one');
      var done = function () { document.body.classList.remove('print-one'); if (li) li.classList.remove('print-this'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      var det = li && li.querySelector('details'); if (det) det.open = true;
      window.print();
    } else if (act === 'del') {
      if (window.confirm('Deze check-in definitief wissen?')) { S.deleteEntry(b.getAttribute('data-id')); render(); }
    } else if (act === 'wipe') {
      if (window.confirm('Alle check-ins en je toestemming wissen? Dit kan niet ongedaan worden gemaakt.')) { S.clearAll(); render(); }
    }
  });

  boot();
})();
