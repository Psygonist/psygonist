/* Maakt van één check-in een pdf-bestand en downloadt dat. Alles gebeurt in de browser (jsPDF, lokaal meegeleverd). */
(function () {
  'use strict';

  var fLong = new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  var fTime = new Intl.DateTimeFormat('nl-NL', { hour: '2-digit', minute: '2-digit' });

  function humanize(id) {
    if (id === 'MomentGewenst') return 'Moment kwam goed uit';
    var t = id.replace(/-/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function num(n) { return n == null ? '–' : String(Math.round(n * 10) / 10).replace('.', ',') + ' / 7'; }

  /* De standaardlettertypen van pdf kennen niet alle tekens: vervang wat ontbreekt. */
  function clean(s) {
    return String(s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2026/g, '...')
      .replace(/[\u00A0\u2009\u202F]/g, ' ').replace(/[^\u0009\u000A\u0020-\u007E\u00A1-\u00FF\u2013\u2014\u2022]/g, '?');
  }

  /* entry: { ts, answers } */
  function save(V, doc, entry) {
    if (!window.jspdf || !window.jspdf.jsPDF) { window.alert('De pdf kon niet worden gemaakt. Laad de pagina opnieuw en probeer het nog eens.'); return; }
    var qmap = {};
    doc.items.forEach(function (it) { if (it.kind === 'question') qmap[it.id] = it; });
    var parts = window.PsyScores.partIndex(V, doc);
    var names = window.PsyScores.PART_NAMES;
    var sc = window.PsyScores.compute(V, doc, entry.answers);
    var d = new Date(entry.ts);

    var pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
    var W = 210, H = 297, M = 20, CW = W - 2 * M, y = M;
    var INK = [31, 52, 45], SOFT = [95, 112, 104], CLAY = [168, 82, 52];

    function need(h) { if (y + h > H - M) { pdf.addPage(); y = M; } }
    function text(str, size, style, color, gap) {
      pdf.setFont('helvetica', style); pdf.setFontSize(size); pdf.setTextColor(color[0], color[1], color[2]);
      var lines = pdf.splitTextToSize(clean(str), CW), lh = size * 0.4;
      lines.forEach(function (l) { need(lh + 1); pdf.text(l, M, y + lh * 0.8); y += lh; });
      y += gap || 0;
    }

    text('Psygonist', 11, 'bold', CLAY, 2);
    text('Check-in van ' + fLong.format(d) + ' om ' + fTime.format(d) + ' uur', 18, 'bold', INK, 4);
    text('Belasting ' + num(sc.belasting) + '   ·   Draagkracht ' + num(sc.draagkracht) + '   ·   Signalen ' + sc.signalen, 11, 'normal', SOFT, 8);

    names.forEach(function (name, k) {
      var qs = doc.items.filter(function (it) {
        return it.kind === 'question' && entry.answers[it.id] != null && Math.min(parts[it.id] || 0, names.length - 1) === k;
      });
      if (!qs.length) return;
      need(16);
      y += 3;
      text(name.toUpperCase(), 9, 'bold', CLAY, 1.5);
      pdf.setDrawColor(220, 214, 204); pdf.line(M, y, W - M, y); y += 3;
      qs.forEach(function (q) {
        need(12);
        text(humanize(q.id), 9, 'normal', SOFT, 0.5);
        text(V.formatAnswer(q, entry.answers[q.id]), 11, 'normal', INK, 3.5);
      });
    });

    var n = pdf.getNumberOfPages();
    for (var i = 1; i <= n; i++) {
      pdf.setPage(i); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(SOFT[0], SOFT[1], SOFT[2]);
      pdf.text('Psygonist · bewaard op je eigen apparaat', M, H - 10);
      pdf.text(i + ' / ' + n, W - M, H - 10, { align: 'right' });
    }
    var p2 = function (x) { return (x < 10 ? '0' : '') + x; };
    pdf.save('psygonist-check-in-' + d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + '.pdf');
  }

  window.PsyPdf = { save: save };
})();
