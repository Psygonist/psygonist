/* Uitleg: vult de teksten die in data/vragenlijst.txt staan (introductie en helpende instructies). */
(function () {
  'use strict';
  var V = window.Vragenlijst;
  var intro = document.getElementById('txt-intro');
  var help = document.getElementById('txt-help');
  if (!V || (!intro && !help)) return;

  fetch('data/vragenlijst.txt', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
    .then(function (t) {
      var doc = V.parse(t);
      if (intro && doc.intro.length) {
        intro.innerHTML = (doc.title ? '<p class="kicker">' + V.escapeHtml(doc.title) + '</p>' : '') +
          doc.intro.map(function (p) { return '<p>' + p.split('\n').map(V.inline).join('<br>') + '</p>'; }).join('');
        intro.hidden = false;
      }
      if (help) {
        // Losse instructies die altijd gelden, zonder het allerlaatste (het bedankje na afloop).
        var list = doc.items.filter(function (it) {
          return it.kind === 'instruction' && it.trigger.type === 'always' && !it.attach;
        });
        list = list.slice(0, -1);
        if (list.length) {
          help.innerHTML = list.map(function (it) {
            var cls = /112|113/.test(JSON.stringify(it.blocks)) ? 'callout help' : 'callout';
            return '<div class="' + cls + '">' + V.renderBlocks(it.blocks) + '</div>';
          }).join('');
        }
      }
    })
    .catch(function (err) { console.warn('Uitlegteksten niet geladen:', err); });
})();
