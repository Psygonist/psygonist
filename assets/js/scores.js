/* Scores per check-in: belasting, draagkracht en signalen. Pas de lijsten hieronder aan om de berekening te wijzigen. */
(function () {
  'use strict';

  /* Draagkracht = gemiddelde van deze 1-7 vragen. Belasting = gemiddelde van alle 1-7 vragen die zijn beantwoord. */
  var DRAAGKRACHT_IDS = ['Omgevingsbewust', 'Meelevend', 'GoedGevoel', 'GezelschapAangenaam'];
  /* Namen van de delen, in volgorde van de vragenlijst. */
  var PART_NAMES = ['Je dag', 'Hoe voel je je', 'Omgeving', 'Signalen'];

  function mean(list) {
    return list.length ? list.reduce(function (a, b) { return a + b; }, 0) / list.length : null;
  }

  function scaleValues(doc, answers, onlyIds) {
    var out = [];
    doc.items.forEach(function (it) {
      if (it.kind !== 'question' || it.type !== 'scale' || it.scale.min !== 1 || it.scale.max !== 7) return;
      if (onlyIds && onlyIds.indexOf(it.id) < 0) return;
      var v = Number(answers[it.id]);
      if (answers[it.id] != null && !isNaN(v)) out.push(v);
    });
    return out;
  }

  /* deel (0-based) per vraag-id */
  function partIndex(V, doc) {
    var map = {}, part = 0;
    doc.items.forEach(function (it, k) {
      if (it.kind === 'instruction' && V.hasQuestionFrom(doc.items, k + 1)) part++;
      if (it.kind === 'question') map[it.id] = part;
    });
    return map;
  }

  function isYesNo(q) {
    var l = q.options.map(function (o) { return o.label.toLowerCase(); });
    return q.type === 'choice' && l.indexOf('ja') >= 0 && l.indexOf('nee') >= 0;
  }

  function compute(V, doc, answers) {
    var parts = partIndex(V, doc);
    var signalen = 0;
    doc.items.forEach(function (it) {
      if (it.kind === 'question' && isYesNo(it) && parts[it.id] >= 3 && String(answers[it.id]).toLowerCase() === 'ja') signalen++;
    });
    return {
      belasting: mean(scaleValues(doc, answers)),
      draagkracht: mean(scaleValues(doc, answers, DRAAGKRACHT_IDS)),
      signalen: signalen
    };
  }

  window.PsyScores = { compute: compute, partIndex: partIndex, PART_NAMES: PART_NAMES };
})();
