/* Check-in: leest data/vragenlijst.txt, toont toestemming en vragen, bewaart antwoorden in de browser. */
(function () {
  'use strict';

  var V = window.Vragenlijst;
  var S = window.PsyStore;
  var root = document.getElementById('checkin');
  if (!root) return;

  var esc = V.escapeHtml;
  var doc = null;
  var flow = [];
  var st = null;
  var timer = null;

  /* ---------- hulpfuncties ---------- */

  function multiline(text) { return String(text).split('\n').map(V.inline).join('<br>'); }
  function sigOf(f) { return 'v2:' + f.map(function (it) { return it.kind === 'question' ? it.id : '#'; }).join('|'); }
  function isBirthYearQuestion(q) {
    return !!q && q.type === 'open' && String(q.id).trim().toLowerCase() === 'geboortejaar';
  }
  function validBirthYear(value) {
    return /^\d{4}$/.test(String(value).trim());
  }

  function shell(kicker, right, pct, inner) {
    var bar = pct == null ? '' :
      '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct +
      '" aria-label="Voortgang van de check-in"><div style="width:' + pct + '%"></div></div>';
    var banner = S.available() ? '' :
      '<p class="ci-banner" role="alert">Je browser laat hier geen opslag toe (bijvoorbeeld in een privévenster). ' +
      'Je kunt de check-in invullen, maar er wordt niets bewaard nadat je de pagina verlaat.</p>';
    var restored = (st && st.restored && !st.committed) ?
      '<div class="ci-restored"><span>We hebben je eerdere antwoorden hersteld.</span>' +
      '<button type="button" class="ci-restart" data-act="restart"><span aria-hidden="true">↻</span> Opnieuw beginnen</button></div>' : '';
    var foot = S.available() ?
      '<p class="ci-foot">Je antwoorden worden automatisch bewaard. Je kunt altijd stoppen en later verdergaan.</p>' : '';
    return '<div class="ci-top"><div class="ci-meta"><p class="kicker">' + esc(kicker) + '</p><p class="small muted">' +
      esc(right || '') + '</p></div>' + bar + '</div>' + banner + restored + '<div class="ci-card">' + inner + '</div>' + foot;
  }

  function show(html) {
    root.innerHTML = html;
    var f = root.querySelector('[data-focus]');
    if (f) f.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  /* ---------- laden ---------- */

  function boot() {
    fetch('data/vragenlijst.txt', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (text) {
        doc = V.parse(text);
        doc.warnings.forEach(function (w) { console.warn('[vragenlijst]', w); });
        route();
      })
      .catch(function (err) {
        console.error(err);
        show(shell('Check-in', '', null,
          '<h1 class="q-title" tabindex="-1" data-focus>De vragenlijst kon niet worden geladen.</h1>' +
          '<div class="ci-body"><p>Open deze pagina via een webserver (bijvoorbeeld GitHub Pages, of lokaal met ' +
          '<code>python3 -m http.server</code>). Rechtstreeks vanaf je bestandssysteem openen werkt niet, ' +
          'omdat de browser dan het bestand <code>data/vragenlijst.txt</code> niet mag lezen.</p></div>' +
          '<div class="actions"><a class="btn btn-ghost" href="index.html">Naar het begin</a></div>'));
      });
  }

  function route() {
    if (doc.consent && !S.consent()) return showConsent();
    var d = S.draft();
    if (d) {
      if (validDraft(d)) return resume(d);
      S.clearDraft();
    }
    startNew();
  }

  /* ---------- toestemming ---------- */

  /* Inleiding, kader met de punten onder de tussenkop, en de slotzin klein eronder. */
  function consentBody(blocks) {
    var h = -1;
    blocks.forEach(function (b, i) { if (h < 0 && b.t === 'h3') h = i; });
    if (h < 0) return V.renderBlocks(blocks);
    var intro = blocks.slice(0, h).map(function (b) {
      return b.t === 'ul' ? b.items.map(function (t) { return '<p class="consent-intro">' + V.inline(t) + '</p>'; }).join('') : V.renderBlocks([b]);
    }).join('');
    var rest = blocks.slice(h + 1);
    var last = rest.length && rest[rest.length - 1].t === 'p' ? rest.pop() : null;
    var points = [];
    rest.forEach(function (b) {
      if (b.t === 'p') b.lines.forEach(function (l) { points.push(l); });
      else if (b.t === 'ul') b.items.forEach(function (l) { points.push(l); });
    });
    return intro +
      '<div class="consent-box"><p class="kicker">' + V.inline(blocks[h].text) + '</p><ul>' +
      points.map(function (t) { return '<li>' + V.inline(t) + '</li>'; }).join('') + '</ul></div>' +
      (last ? '<p class="consent-note">' + last.lines.map(V.inline).join('<br>') + '</p>' : '');
  }

  function showConsent() {
    var c = doc.consent;
    var labels = c.buttons.length ? c.buttons : ['Accepteren'];
    var acceptIdx = labels.findIndex(function (l) { return /^accept|^akkoord|^ja\b/i.test(l); });
    if (acceptIdx < 0) acceptIdx = labels.length - 1;
    var accept = labels[acceptIdx];
    var declines = labels.filter(function (_, i) { return i !== acceptIdx; });
    var inner = '<div class="consent"><h1 class="q-title" tabindex="-1" data-focus>' + V.inline(c.title || 'Voordat je begint') + '</h1>' +
      consentBody(c.blocks) + '</div>' +
      '<div class="actions"><button class="btn btn-primary" data-act="accept">' + esc(accept) + '</button>' +
      declines.map(function (l) { return '<button class="btn btn-ghost" data-act="decline">' + esc(l) + '</button>'; }).join('') + '</div>';
    // Toestemming hoort bij deel 1 ("Vooraf"); het aantal delen volgt uit de eerste check-in.
    var P = partsOf(V.buildFlow(doc, { n: 1, first: true, halfway: false }));
    if (P.pre) show(shell('Vooraf', 'Deel 1 van ' + P.total, Math.round(50 / P.total), inner));
    else show(shell('Vooraf', '', null, inner));
  }

  function showDeclined() {
    show(shell('Vooraf', '', null,
      '<h1 class="q-title" tabindex="-1" data-focus>Geen probleem.</h1>' +
      '<div class="ci-body"><p>Er is niets bewaard. Je kunt later altijd terugkomen.</p></div>' +
      '<div class="actions"><a class="btn btn-ghost" href="index.html">Naar het begin</a></div>'));
  }

  /* ---------- starten en hervatten ---------- */

  function isHalfway(list) {
    var has = doc.items.some(function (it) { return it.trigger.type === 'halfway'; });
    if (!has || !list.length || S.flag('halfwayAsked')) return false;
    var days = Number(doc.settings.requiredDays) || 365;
    return (Date.now() - new Date(list[0].ts).getTime()) / 86400000 >= days / 2;
  }

  function startNew() {
    var list = S.entries();
    var today = S.dayKey(new Date());
    var ctx = {
      n: list.filter(function (e) { return S.dayKey(e.ts) === today; }).length + 1,
      first: list.length === 0,
      halfway: isHalfway(list)
    };
    flow = V.buildFlow(doc, ctx);
    if (!flow.length) {
      show(shell('Check-in', '', null, '<h1 class="q-title" tabindex="-1" data-focus>Er zijn geen vragen gevonden.</h1>'));
      return;
    }
    st = { ctx: ctx, idx: 0, history: [], answers: {}, startedAt: new Date().toISOString(), committed: false, saved: false, sig: sigOf(flow) };
    renderItem();
  }

  function validDraft(d) {
    if (!d || !d.ctx || !Array.isArray(d.history) || typeof d.idx !== 'number') return false;
    var f = V.buildFlow(doc, d.ctx);
    return d.sig === sigOf(f) && d.idx >= 0 && d.idx < f.length;
  }

  function resume(d) {
    flow = V.buildFlow(doc, d.ctx);
    st = { ctx: d.ctx, idx: d.idx, history: d.history, answers: d.answers || {}, startedAt: d.startedAt, committed: false, saved: false, sig: d.sig, restored: d.restoreNoticeDismissed !== true };
    renderItem();
  }

  /* ---------- schermen ---------- */

  /* Delen: "Vooraf" (alleen bij de eerste check-in), de delen uit de vragenlijst en "Afsluiting". */
  function isStart(it) { return !!(it.trigger && it.trigger.type === 'start'); }

  function partsOf(list) {
    var hasPre = list.some(isStart), cur = 0, seen = false, num = [];
    list.forEach(function (it, k) {
      if (isStart(it)) { num.push(1); return; }
      var boundary = it.kind === 'instruction' && V.hasQuestionFrom(list, k + 1);
      if (!seen) { cur = hasPre ? 2 : 1; seen = true; } else if (boundary) cur++;
      num.push(V.hasQuestionFrom(list, k) ? cur : 0);
    });
    var total = cur + 1;
    num = num.map(function (n) { return n === 0 ? total : n; });
    return { num: num, total: total, pre: hasPre, content: cur - (hasPre ? 1 : 0) };
  }

  function renderItem() {
    var it = flow[st.idx];
    var P = partsOf(flow);
    var cur = P.num[st.idx];
    var names = window.PsyScores.PART_NAMES;
    var kicker;
    if (cur === P.total) kicker = 'Afsluiting';
    else if (P.pre && cur === 1) kicker = 'Vooraf';
    else kicker = P.content === names.length ? names[cur - (P.pre ? 2 : 1)] : 'Check-in';
    var first = -1, count = 0;
    P.num.forEach(function (n, k) { if (n === cur) { if (first < 0) first = k; count++; } });
    var frac = count > 1 ? (st.idx - first) / count : 0;
    var pct = Math.max(3, Math.min(100, Math.round(100 * (cur - 0.5 + 0.5 * frac) / P.total)));
    var right = 'Deel ' + cur + ' van ' + P.total;
    show(shell(kicker, right, pct, it.kind === 'question' ? questionHtml(it) : instructionHtml(it)));
  }

  function backButton() {
    return (st.history.length && !st.committed) ? '<button class="btn btn-quiet" data-act="back">← Terug</button>' : '';
  }

  function instructionHtml(it) {
    var last = st.idx === flow.length - 1;
    var blocks = it.blocks, head = '', rest = '';
    if (blocks.length && blocks[0].t === 'p') {
      head = '<h1 class="q-title" tabindex="-1" data-focus>' + V.inline(blocks[0].lines[0]) + '</h1>';
      rest = blocks[0].lines.slice(1).map(function (l) { return '<p>' + V.inline(l) + '</p>'; }).join('') + V.renderBlocks(blocks.slice(1));
    } else rest = V.renderBlocks(blocks);
    return head + (rest ? '<div class="ci-body"' + (head ? '' : ' tabindex="-1" data-focus') + '>' + rest + '</div>' : '') +
      '<div class="actions">' + backButton() + '<span class="spacer"></span>' +
      '<button class="btn btn-primary" data-act="next">' + (last ? 'Klaar' : 'Verder <span class="arrow">→</span>') + '</button></div>';
  }

  function questionHtml(q) {
    var cur = st.answers[q.id];
    var lines = String(q.prompt).split('\n');
    var title = lines.pop();
    var html = (lines.length ? '<p class="q-eyebrow">' + multiline(lines.join('\n')) + '</p>' : '') +
      '<h1 class="q-title" tabindex="-1" data-focus>' + V.inline(title) + '</h1>';
    if (q.multi) html += '<p class="q-hint">Meerdere keuzes mogelijk</p>';

    if (q.type === 'choice') html += choiceHtml(q, cur);
    else if (q.type === 'scale') html += scaleHtml(q, cur);
    else if (isBirthYearQuestion(q)) {
      var birthError = cur && !validBirthYear(cur) ? '' : ' hidden';
      html += '<input class="field input-field" id="ta" type="text" inputmode="numeric" autocomplete="bday-year" placeholder="Bijv. 1990" pattern="[0-9]{4}" required aria-label="' + esc(title) + '" aria-describedby="birth-year-error" value="' + esc(cur || '') + '">' +
        '<p class="field-error" id="birth-year-error"' + birthError + '>Vul een geboortejaar van precies vier cijfers in, bijvoorbeeld 1990.</p>';
    } else html += '<textarea class="field" id="ta" rows="5" aria-label="' + esc(q.prompt) + '">' + esc(cur || '') + '</textarea>';

    var nextLabel = q.type === 'open' && !isBirthYearQuestion(q) && !(cur && String(cur).trim()) ? 'Overslaan' : 'Verder <span class="arrow">→</span>';
    html += '<div class="actions">' + backButton() + '<span class="spacer"></span>' +
      '<button class="btn btn-primary" id="nextBtn" data-act="next"' + (canNext(q) ? '' : ' disabled') + '>' + nextLabel + '</button></div>';
    return html;
  }

  function choiceHtml(q, cur) {
    var type = q.multi ? 'checkbox' : 'radio';
    var yn = !q.multi && q.options.length === 2 && q.options.every(function (o) { return /^(ja|nee)$/i.test(o.label.trim()); });
    var chips = q.multi || q.singleChoice;
    var cls = chips ? 'chips' : 'choices' + (yn ? ' yesno' : (q.options.length > 6 ? ' cols' : ''));
    return '<fieldset class="' + cls + '"><legend class="visually-hidden">' + esc(q.prompt) + '</legend>' +
      q.options.map(function (o, i) {
        var on = q.multi ? (Array.isArray(cur) && cur.indexOf(o.label) > -1) : cur === o.label;
        return '<label class="' + (chips ? 'chip' : 'choice') + '"><input type="' + type + '" name="a" value="' + i + '"' + (on ? ' checked' : '') +
          '><span>' + esc(o.label) + '</span></label>';
      }).join('') + '</fieldset>';
  }

  function scaleHtml(q, cur) {
    var s = q.scale;
    var n = s.max - s.min + 1;
    var labels = (s.minLabel || s.maxLabel) ? [s.minLabel, s.maxLabel] : null;
    if (n <= 10) {
      var cells = '';
      for (var v = s.min; v <= s.max; v++) {
        cells += '<label><input type="radio" name="a" value="' + v + '"' + (cur === v ? ' checked' : '') + '><span>' + v + '</span></label>';
      }
      return '<fieldset class="scale"><legend class="visually-hidden">' + esc(q.prompt) + '</legend><div class="scale-row" style="--n:' + n + '">' + cells + '</div>' +
        (labels ? '<div class="scale-labels"><span>' + esc(labels[0]) + '</span><span>' + esc(labels[1]) + '</span></div>' : '') + '</fieldset>';
    }
    var start = cur == null ? Math.round((s.min + s.max) / 2) : cur;
    return '<div class="slider"><output id="sl-out" for="sl" class="' + (cur == null ? 'empty' : '') + '">' + (cur == null ? 'Schuif om te kiezen' : cur) + '</output>' +
      '<input id="sl" type="range" min="' + s.min + '" max="' + s.max + '" step="1" value="' + start + '" aria-label="' + esc(q.prompt) + '">' +
      '<div class="slider-ends"><span>' + (labels && labels[0] ? esc(labels[0]) : s.min) + '</span><span>' + (labels && labels[1] ? esc(labels[1]) : s.max) + '</span></div></div>';
  }

  function fmt1(n) { return n == null ? '–' : String(Math.round(n * 10) / 10).replace('.', ',') + ' / 7'; }

  function showDone() {
    var saved = st && st.saved;
    if (!saved) {
      show(shell('Klaar', '', 100,
        '<h1 class="q-title" tabindex="-1" data-focus>Er is niets bewaard.</h1>' +
        '<div class="ci-body"><p>Je hebt alle vragen overgeslagen, dus er is niets opgeslagen.</p></div>' +
        '<div class="actions"><a class="btn btn-primary" href="index.html">Naar het begin</a></div>'));
      return;
    }
    var sc = window.PsyScores.compute(V, doc, st.finalAnswers || {});
    var li = function (t, cls) { return '<li class="' + cls + '"><span aria-hidden="true"></span>' + t + '</li>'; };
    var niet = ['Zwijgen en blijven staan is niet hetzelfde als instemmen.',
      'Je hoeft niet op de ander in te gaan omdat je vriendelijk of sociaal hoort te zijn.',
      'Merk je dat je wegdrijft, laat je dan niet meevoeren in een gedachtegang.',
      'Je hoeft niet te gaan puzzelen over waarom een ander om jouw verhaal heen praat of het verdraait.'];
    var wel = ['Blijf rustig en bij jezelf, ook als het om je heen onrustig is.',
      'Zeg van tevoren wat je nodig hebt. Ga zware gesprekken liever uit de weg.',
      'Geef van tevoren aan hoeveel tijd je hebt. Laat het probleem achter en loop weg als dat nodig is.',
      'Luister naar je gevoel, het zegt vaak iets wat klopt. Twijfel je? Leg het voor aan iemand die je vertrouwt.'];
    show(
      '<div class="done" data-state="ready">' +
      '<div class="ci-card done-card"><p class="kicker">Bedankt voor het beantwoorden</p>' +
      '<h1 class="q-title" tabindex="-1" data-focus>Dit is genoteerd.</h1>' +
      '<p class="done-lead">Je antwoorden zijn alleen op dit apparaat bewaard en zijn er ook alleen terug te zien. Neem even de tijd om te voelen wat deze check-in bij je oproept.</p>' +
      '<dl class="done-stats"><div><dt class="kicker">Belasting</dt><dd>' + fmt1(sc.belasting) + '</dd></div>' +
      '<div><dt class="kicker">Draagkracht</dt><dd>' + fmt1(sc.draagkracht) + '</dd></div>' +
      '<div><dt class="kicker">Signalen</dt><dd>' + sc.signalen + '</dd></div></dl></div>' +
      '<div class="ci-card done-help"><div><p class="kicker">Helpende informatie: wat niet te doen</p><ul class="dots">' +
      niet.map(function (t) { return li(t, 'dot-clay'); }).join('') + '</ul></div>' +
      '<div><p class="kicker">Helpende informatie: wat wél te doen</p><ul class="dots">' +
      wel.map(function (t) { return li(t, 'dot-sage'); }).join('') + '</ul></div></div>' +
      '<div class="actions done-actions"><a class="btn btn-primary" href="overzicht.html">Naar je overzicht</a>' +
      '<button type="button" class="btn btn-ghost" data-act="print">Bewaar als pdf</button>' +
      '<a class="link-quiet" href="index.html">Terug naar de startpagina</a></div></div>');
  }

  /* ---------- antwoorden en navigatie ---------- */

  function canNext(q) {
    if (isBirthYearQuestion(q)) {
      var birthValue = st.answers[q.id];
      return validBirthYear(birthValue);
    }
    if (q.type === 'open') return true;
    var a = st.answers[q.id];
    return a != null && !(Array.isArray(a) && !a.length);
  }

  function saveDraft() {
    if (st.committed) return;
    S.setDraft({ ctx: st.ctx, idx: st.idx, history: st.history, answers: st.answers, startedAt: st.startedAt, sig: st.sig, restoreNoticeDismissed: st.restored === false });
  }

  function setAnswer(q, v) {
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) delete st.answers[q.id];
    else st.answers[q.id] = v;
    var btn = document.getElementById('nextBtn');
    if (isBirthYearQuestion(q)) {
      var input = document.getElementById('ta');
      var error = document.getElementById('birth-year-error');
      var invalid = typeof v === 'string' && v.trim() !== '' && !validBirthYear(v);
      if (input) input.setAttribute('aria-invalid', invalid ? 'true' : 'false');
      if (error) error.hidden = !invalid;
    }
    if (btn) {
      btn.disabled = !canNext(q);
      if (q.type === 'open' && !isBirthYearQuestion(q)) btn.innerHTML = (typeof v === 'string' && v.trim()) ? 'Verder <span class="arrow">→</span>' : 'Overslaan';
    }
    saveDraft();
  }

  function autoAdvance() {
    clearTimeout(timer);
    var at = st.idx;
    timer = setTimeout(function () { if (st && st.idx === at) go(false); }, 350);
  }

  function commit() {
    var answers = {};
    st.history.forEach(function (i) {
      var it = flow[i];
      if (it && it.kind === 'question' && st.answers[it.id] != null) answers[it.id] = st.answers[it.id];
    });
    st.finalAnswers = answers;
    st.savedAt = new Date().toISOString();
    if (Object.keys(answers).length) {
      S.addEntry({ id: S.uid(), ts: st.startedAt, n: st.ctx.n, answers: answers });
      st.saved = true;
    }
    if (st.ctx.halfway) S.setFlag('halfwayAsked', true);
    S.clearDraft();
    st.committed = true;
  }

  function go(skip) {
    clearTimeout(timer);
    if (st.restored) {
      st.restored = false;
      var restoredNotice = root.querySelector('.ci-restored');
      if (restoredNotice) restoredNotice.remove();
    }
    var it = flow[st.idx];
    var ans = null;
    if (it.kind === 'question') {
      if (skip) delete st.answers[it.id];
      else {
        var a = st.answers[it.id];
        if (typeof a === 'string') { a = a.trim(); if (a) st.answers[it.id] = a; else { delete st.answers[it.id]; a = null; } }
        ans = (a == null || (Array.isArray(a) && !a.length)) ? null : a;
      }
    }
    st.history.push(st.idx);
    var next = V.nextIndex(flow, st.idx, ans);
    if (!st.committed && !V.hasQuestionFrom(flow, next)) commit();
    if (next >= flow.length) return showDone();
    st.idx = next;
    saveDraft();
    renderItem();
  }

  function back() {
    clearTimeout(timer);
    if (st.committed || !st.history.length) return;
    st.idx = st.history.pop();
    saveDraft();
    renderItem();
  }

  /* ---------- events ---------- */

  root.addEventListener('click', function (e) {
    var t = e.target;
    if (t.id === 'sl') { onSlider(t); return; }
    // Opnieuw tikken op het al gekozen antwoord (bijv. na "Terug") bevestigt de vraag.
    if (st && t.name === 'a' && t.type === 'radio') {
      var q = flow[st.idx];
      var val = q.type === 'scale' ? Number(t.value) : (q.options[Number(t.value)] || {}).label;
      if (st.answers[q.id] !== undefined && st.answers[q.id] === val) autoAdvance();
      return;
    }
    var b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    switch (b.getAttribute('data-act')) {
      case 'accept': S.setConsent({ ts: new Date().toISOString() }); route(); break;
      case 'decline': showDeclined(); break;
      case 'restart': S.clearDraft(); startNew(); break;
      case 'next': go(false); break;
      case 'skip': go(true); break;
      case 'back': back(); break;
      case 'print': window.PsyPdf.save(V, doc, { ts: st.savedAt || new Date().toISOString(), answers: st.finalAnswers || {} }); break;
    }
  });

  function onSlider(el) {
    var q = flow[st.idx];
    var out = document.getElementById('sl-out');
    out.textContent = el.value;
    out.classList.remove('empty');
    setAnswer(q, Number(el.value));
  }

  root.addEventListener('change', function (e) {
    var t = e.target;
    if (!st || t.name !== 'a') return;
    var q = flow[st.idx];
    if (q.type === 'choice') {
      if (q.multi) {
        var vals = [].slice.call(root.querySelectorAll('input[name="a"]:checked')).map(function (i) { return q.options[Number(i.value)].label; });
        setAnswer(q, vals);
      } else {
        setAnswer(q, q.options[Number(t.value)].label);
        autoAdvance();
      }
    } else if (q.type === 'scale') {
      setAnswer(q, Number(t.value));
      autoAdvance();
    }
  });

  root.addEventListener('input', function (e) {
    var t = e.target;
    if (!st) return;
    if (t.id === 'sl') onSlider(t);
    else if (t.id === 'ta') setAnswer(flow[st.idx], t.value);
  });

  boot();
})();
