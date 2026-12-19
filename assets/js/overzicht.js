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
    var days = {};
    entries.forEach(function (e) { days[S.dayKey(e.ts)] = 1; });
    var first = new Date(entries[0].ts);
    var last = new Date(entries[entries.length - 1].ts);

    root.innerHTML =
      '<div class="stats">' +
        stat('Check-ins', entries.length, 'sinds ' + fLong.format(first)) +
        stat('Dagen', Object.keys(days).length, 'met minstens één check-in') +
        stat('Laatste', fShort.format(last), fTime.format(last) + ' uur') +
      '</div>' +
      '<section class="panel" aria-labelledby="h-verken"><h2 id="h-verken">Verloop per vraag</h2>' +
        '<p class="sub">Kies een vraag om te zien hoe je antwoorden zich over de tijd gedragen. Bij schaalvragen is elke stip één check-in.</p>' +
        explorerSelect() + '<div id="explorer-out" aria-live="polite"></div></section>' +
      yesPanel() +
      '<section class="panel" aria-labelledby="h-log"><h2 id="h-log">Logboek</h2>' +
        '<p class="sub">Al je check-ins, nieuwste eerst. Open er een om je antwoorden te lezen.</p><div class="log" id="log">' + logHtml() + '</div></section>' +
      '<section class="panel" aria-labelledby="h-data"><h2 id="h-data">Je gegevens</h2>' +
        '<p class="sub">Je antwoorden staan alleen in deze browser, op dit apparaat. Je kunt ze downloaden om te bewaren of mee te nemen naar een gesprek, of voorgoed wissen.</p>' +
        '<div class="tools"><button class="btn btn-ghost btn-sm" data-act="json">Download als JSON</button>' +
        '<button class="btn btn-ghost btn-sm" data-act="csv">Download als CSV (Excel)</button>' +
        '<button class="btn btn-danger btn-sm" data-act="wipe">Alles wissen</button></div></section>';

    drawExplorer(document.getElementById('sel').value);
  }

  function stat(label, value, sub) {
    return '<div class="stat"><p class="kicker">' + esc(label) + '</p><p class="v">' + esc(value) + '</p><p class="s">' + esc(sub) + '</p></div>';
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

  /* ---------- logboek ---------- */

  function logHtml() {
    return entries.slice().reverse().map(function (e) {
      var d = new Date(e.ts);
      var ids = Object.keys(e.answers);
      var ordered = doc.items.filter(function (it) { return it.kind === 'question' && e.answers[it.id] != null; }).map(function (it) { return it.id; });
      ids.forEach(function (id) { if (ordered.indexOf(id) < 0) ordered.push(id); });
      return '<details data-id="' + esc(e.id) + '"><summary><b>' + esc(fDay.format(d)) + ' · ' + esc(fTime.format(d)) + '</b>' +
        '<span class="meta">' + ids.length + (ids.length === 1 ? ' antwoord' : ' antwoorden') + '</span></summary><div class="body"><dl>' +
        ordered.map(function (id) {
          var q = qmap[id];
          return '<div><dt>' + esc(q ? short(q.prompt, 160) : id) + '</dt><dd>' + esc(V.formatAnswer(q, e.answers[id])) + '</dd></div>';
        }).join('') + '</dl><div class="row-actions"><button class="btn btn-danger btn-sm" data-act="del" data-id="' + esc(e.id) + '">Deze check-in wissen</button></div></div></details>';
    }).join('');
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
    else if (act === 'del') {
      if (window.confirm('Deze check-in definitief wissen?')) { S.deleteEntry(b.getAttribute('data-id')); render(); }
    } else if (act === 'wipe') {
      if (window.confirm('Alle check-ins en je toestemming wissen? Dit kan niet ongedaan worden gemaakt.')) { S.clearAll(); render(); }
    }
  });

  boot();
})();
