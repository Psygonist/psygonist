/*
 * Parser en flow-logica voor de vragenlijst in eigen opmaaktaal (data/vragenlijst.txt).
 * Werkt in de browser (window.Vragenlijst) en in Node (module.exports), zodat hij testbaar is.
 *
 * Syntaxis (samengevat):
 *   Tekst voor ~BEGIN            titel (eerste regel) + introductie
 *   ~BEGIN … ~EINDE              de eigenlijke vragenlijst
 *   sleutel:  /  waarde          instellingen (boven het eerste !-blok)
 *   /* … *\/                      commentaar (ook over meerdere regels)
 *   ! InformedConsent            toestemmingsscherm: # titel, ### kopje, * opsomming (afsluiten met een losse *),
 *                                gewone alinea's, >>> knoppen
 *   !Instruction                 los instructiescherm
 *   !Instruction⎜                instructie die boven de eerstvolgende vraag blijft staan
 *   !Question                    vraag: regel 1 = naam, daarna de vraagtekst, daarna
 *                                  >>> optie [--> Doelvraag]   keuzevraag, met optionele sprong
 *                                  1 --- 7  (+ "Min --- Max")  schaalvraag
 *                                  (niets)                      open vraag
 *   !QuestionAtStart             alleen bij de allereerste check-in
 *   !QuestionAtResponse:N        alleen bij de N-de check-in van de dag
 *   !QuestionAfterLotusResponse:halfway   eenmalig, na de helft van requiredDays
 *   **vet**  en  *cursief*       inline opmaak
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Vragenlijst = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Keuzevragen met minimaal zoveel opties (en zonder sprong) mogen meerdere antwoorden krijgen.
  // De opmaaktaal kent hier geen eigen markering voor; pas dit getal aan als je dat anders wilt.
  var MULTI_MIN_OPTIONS = 5;

  var HEADER_FULL = /^!\s*([A-Za-z]+)\s*([\u239C\u23D0\u23DC|])?\s*(?::\s*(\S+))?\s*$/;

  function matchHeader(line) {
    return HEADER_FULL.exec(line);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function inline(text) {
    var h = escapeHtml(text);
    h = h.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, '$1<em>$2</em>');
    return h;
  }

  /* ---------- rijke tekstblokken (consent, instructies) ---------- */

  function parseRich(lines) {
    var blocks = [];
    var i = 0;
    var para = null;
    function flushPara() {
      if (para && para.length) blocks.push({ t: 'p', lines: para });
      para = null;
    }
    while (i < lines.length) {
      var raw = lines[i];
      var line = raw.trim();
      if (!line) { flushPara(); i++; continue; }
      if (line === '*') { flushPara(); i++; continue; }          // losse afsluiter
      var m;
      if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) {
        flushPara();
        blocks.push({ t: m[1].length === 1 ? 'h1' : 'h3', text: m[2].trim() });
        i++; continue;
      }
      if (/^\*\s+\S/.test(line)) {
        flushPara();
        var item = [line.replace(/^\*\s+/, '')];
        i++;
        while (i < lines.length) {
          var nl = lines[i].trim();
          if (!nl) break;
          if (nl === '*') { i++; break; }
          if (/^\*\s+\S/.test(nl) || /^>>>/.test(nl) || /^#{1,3}\s/.test(nl)) break;
          item.push(nl);
          i++;
        }
        var last = blocks[blocks.length - 1];
        if (last && last.t === 'ul') last.items.push(item.join(' '));
        else blocks.push({ t: 'ul', items: [item.join(' ')] });
        continue;
      }
      if (/^>>>/.test(line)) {
        flushPara();
        var label = line.replace(/^>>>\s*/, '');
        var last2 = blocks[blocks.length - 1];
        if (last2 && last2.t === 'buttons') last2.labels.push(label);
        else blocks.push({ t: 'buttons', labels: [label] });
        i++; continue;
      }
      (para = para || []).push(line);
      i++;
    }
    flushPara();
    return blocks;
  }

  function renderBlocks(blocks) {
    return blocks.map(function (b) {
      switch (b.t) {
        case 'h1': return '<h2>' + inline(b.text) + '</h2>';
        case 'h3': return '<h3>' + inline(b.text) + '</h3>';
        case 'p': return '<p>' + b.lines.map(inline).join('<br>') + '</p>';
        case 'ul': return '<ul>' + b.items.map(function (t) { return '<li>' + inline(t) + '</li>'; }).join('') + '</ul>';
        default: return '';
      }
    }).join('');
  }

  /* ---------- vragen ---------- */

  function parseQuestion(lines, warnings, label) {
    var ls = lines.map(function (l) { return l.replace(/\s+$/, ''); }).filter(function (l) { return l.trim() !== ''; });
    if (!ls.length) { warnings.push(label + ': lege vraag'); return null; }
    var q = { kind: 'question', id: ls[0].trim(), prompt: '', type: 'open', options: [], scale: null };
    var prompt = [];
    var expectLabels = false;
    for (var i = 1; i < ls.length; i++) {
      var l = ls[i].trim();
      var m;
      if (/^>>>/.test(l)) {
        var parts = l.replace(/^>>>\s*/, '').split(/\s*-->\s*/);
        q.options.push({ label: parts[0].trim(), target: parts[1] ? parts[1].trim() : null });
        expectLabels = false;
      } else if (!q.scale && !q.options.length && (m = /^(-?\d+)\s*---\s*(-?\d+)$/.exec(l))) {
        q.scale = { min: parseInt(m[1], 10), max: parseInt(m[2], 10), minLabel: '', maxLabel: '' };
        expectLabels = true;
      } else if (q.scale && expectLabels && (m = /^(.*?)\s*---\s*(.*)$/.exec(l))) {
        q.scale.minLabel = m[1].trim();
        q.scale.maxLabel = m[2].trim();
        expectLabels = false;
      } else if (q.options.length || q.scale) {
        warnings.push('Vraag "' + q.id + '": onverwachte regel na het antwoordtype: "' + l + '"');
      } else {
        prompt.push(l);
      }
    }
    q.prompt = prompt.join('\n');
    q.type = q.options.length ? 'choice' : q.scale ? 'scale' : 'open';
    if (!q.prompt) warnings.push('Vraag "' + q.id + '" heeft geen vraagtekst');
    if (q.scale && q.scale.min >= q.scale.max) warnings.push('Vraag "' + q.id + '": schaal loopt niet op');
    q.multi = q.type === 'choice' && q.options.length >= MULTI_MIN_OPTIONS && !q.options.some(function (o) { return o.target; });
    return q;
  }

  function parseSettings(lines) {
    var s = {};
    var key = null;
    lines.forEach(function (raw) {
      var l = raw.trim();
      if (!l) return;
      var m = /^([A-Za-z][A-Za-z0-9]*):?$/.exec(l);
      if (m) { key = m[1]; if (!(key in s)) s[key] = ''; return; }
      if (key) { s[key] = /^-?\d+(\.\d+)?$/.test(l) ? Number(l) : l; }
    });
    return s;
  }

  function triggerFor(suffix, arg, warnings, name) {
    if (!suffix) return { type: 'always' };
    if (suffix === 'AtStart') return { type: 'start' };
    if (suffix === 'AtResponse') {
      var n = parseInt(arg, 10);
      if (!(n >= 1)) { warnings.push(name + ': ongeldig nummer "' + arg + '"'); n = 0; }
      return { type: 'response', n: n };
    }
    if (suffix === 'AfterLotusResponse') {
      if (arg && arg !== 'halfway') warnings.push(name + ': onbekende waarde "' + arg + '", behandeld als halfway');
      return { type: 'halfway' };
    }
    return { type: 'always' };
  }

  /* ---------- hoofdparser ---------- */

  function parse(text) {
    var warnings = [];
    text = String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

    var iBegin = text.search(/^~BEGIN[ \t]*$/m);
    var iEnd = text.search(/^~EINDE[ \t]*$/m);
    var pre = '', body = text;
    if (iBegin >= 0) {
      pre = text.slice(0, iBegin);
      body = text.slice(text.indexOf('\n', iBegin) + 1 || text.length);
      if (iEnd >= 0) body = text.slice(text.indexOf('\n', iBegin) + 1, iEnd);
    } else {
      warnings.push('~BEGIN ontbreekt; het hele bestand is als vragenlijst gelezen');
    }
    if (iBegin >= 0 && iEnd < 0) warnings.push('~EINDE ontbreekt');

    var strip = function (s) { return s.replace(/\/\*[\s\S]*?\*\//g, ''); };
    pre = strip(pre);
    body = strip(body);

    var preParas = pre.split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(Boolean);
    var doc = {
      title: preParas[0] || '',
      intro: preParas.slice(1),
      settings: {},
      consent: null,
      items: [],
      warnings: warnings
    };

    var lines = body.split('\n');
    var blocks = [];
    var cur = null;
    var settingsLines = [];
    lines.forEach(function (line) {
      var h = matchHeader(line.trim());
      if (h) {
        cur = { name: h[1], attach: !!h[2], arg: h[3] || '', lines: [] };
        blocks.push(cur);
      } else if (cur) cur.lines.push(line);
      else settingsLines.push(line);
    });
    doc.settings = parseSettings(settingsLines);

    blocks.forEach(function (b, idx) {
      var label = '!' + b.name + (b.arg ? ':' + b.arg : '') + ' (blok ' + (idx + 1) + ')';
      if (b.name === 'InformedConsent') {
        var rich = parseRich(b.lines);
        var title = '';
        var rest = [];
        var buttons = [];
        rich.forEach(function (r) {
          if (r.t === 'h1' && !title) title = r.text;
          else if (r.t === 'buttons') buttons = buttons.concat(r.labels);
          else rest.push(r);
        });
        doc.consent = { title: title, blocks: rest, buttons: buttons };
        return;
      }
      var m = /^(Question|Instruction)(AtStart|AtResponse|AfterLotusResponse)?$/.exec(b.name);
      if (!m) { warnings.push('Onbekend blokttype ' + label); return; }
      var trigger = triggerFor(m[2], b.arg, warnings, label);
      if (m[1] === 'Instruction') {
        doc.items.push({ kind: 'instruction', trigger: trigger, attach: b.attach, blocks: parseRich(b.lines) });
      } else {
        var q = parseQuestion(b.lines, warnings, label);
        if (q) { q.trigger = trigger; doc.items.push(q); }
      }
    });

    // Validatie: unieke namen en geldige sprongdoelen
    var ids = {};
    doc.items.forEach(function (it) {
      if (it.kind !== 'question') return;
      if (ids[it.id]) warnings.push('Dubbele vraagnaam: ' + it.id);
      ids[it.id] = true;
    });
    doc.items.forEach(function (it) {
      if (it.kind !== 'question') return;
      it.options.forEach(function (o) {
        if (o.target && !ids[o.target]) warnings.push('Vraag "' + it.id + '": sprongdoel "' + o.target + '" bestaat niet');
      });
    });
    return doc;
  }

  /* ---------- flow ---------- */

  function active(trigger, ctx) {
    switch (trigger.type) {
      case 'always': return true;
      case 'start': return !!ctx.first;
      case 'response': return ctx.n === trigger.n;
      case 'halfway': return !!ctx.halfway;
    }
    return false;
  }

  function buildFlow(doc, ctx) {
    return doc.items.filter(function (it) { return active(it.trigger, ctx || {}); });
  }

  function findIndex(flow, id) {
    for (var i = 0; i < flow.length; i++) if (flow[i].kind === 'question' && flow[i].id === id) return i;
    return -1;
  }

  // Een gekoppelde instructie (⎜) krijgt geen eigen scherm als er een vraag op volgt.
  function normalize(flow, i) {
    while (i < flow.length - 1 && flow[i].kind === 'instruction' && flow[i].attach) i++;
    return i;
  }

  function attachedNotes(flow, i) {
    var notes = [];
    for (var k = i - 1; k >= 0 && flow[k].kind === 'instruction' && flow[k].attach; k--) notes.unshift(flow[k]);
    return notes;
  }

  function hasQuestionFrom(flow, i) {
    for (var k = i; k < flow.length; k++) if (flow[k].kind === 'question') return true;
    return false;
  }

  // answer === undefined/null betekent overgeslagen
  function nextIndex(flow, i, answer) {
    var it = flow[i];
    var target = null;
    if (it.kind === 'question' && it.type === 'choice') {
      var opt = null;
      if (answer != null && !Array.isArray(answer)) {
        opt = it.options.filter(function (o) { return o.label === answer; })[0] || null;
      } else if (answer == null) {
        opt = it.options.filter(function (o) { return o.target; })[0] || null;   // overslaan volgt de sprong
      }
      if (opt && opt.target) target = opt.target;
    }
    if (target) {
      var t = findIndex(flow, target);
      if (t > i) return normalize(flow, t);
    }
    return normalize(flow, i + 1);
  }

  // Delen voor de voortgangsaanduiding: elke instructie met vragen erna begint een nieuw deel.
  function partInfo(flow, i) {
    var total = 1, current = 1;
    for (var k = 0; k < flow.length; k++) {
      if (flow[k].kind === 'instruction' && hasQuestionFrom(flow, k + 1)) {
        total++;
        if (k < i) current++;
      }
    }
    return { current: current, total: total };
  }

  function formatAnswer(q, a) {
    if (a == null || a === '') return '';
    if (Array.isArray(a)) return a.join(', ');
    return String(a);
  }

  return {
    MULTI_MIN_OPTIONS: MULTI_MIN_OPTIONS,
    parse: parse,
    parseRich: parseRich,
    renderBlocks: renderBlocks,
    inline: inline,
    escapeHtml: escapeHtml,
    buildFlow: buildFlow,
    findIndex: findIndex,
    normalize: normalize,
    attachedNotes: attachedNotes,
    hasQuestionFrom: hasQuestionFrom,
    nextIndex: nextIndex,
    partInfo: partInfo,
    formatAnswer: formatAnswer
  };
});
