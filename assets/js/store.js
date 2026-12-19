/*
 * Opslag in de browser (localStorage). Er wordt niets naar een server gestuurd.
 * Als opslaan niet lukt (bijv. privévenster), valt alles terug op geheugen voor de duur van de pagina.
 */
(function () {
  'use strict';
  var P = 'psygonist.v1.';
  var mem = {};

  function available() {
    try {
      var k = P + 'test';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return true;
    } catch (e) { return false; }
  }

  function get(key, fallback) {
    try {
      var v = localStorage.getItem(P + key);
      if (v != null) return JSON.parse(v);
    } catch (e) { /* val terug op geheugen */ }
    return key in mem ? mem[key] : fallback;
  }

  function set(key, value) {
    mem[key] = value;
    try { localStorage.setItem(P + key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  function del(key) {
    delete mem[key];
    try { localStorage.removeItem(P + key); } catch (e) { /* niets */ }
  }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  function entries() {
    var list = get('entries', []);
    return Array.isArray(list) ? list.slice().sort(function (a, b) { return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0; }) : [];
  }

  window.PsyStore = {
    available: available,
    uid: uid,
    dayKey: dayKey,
    entries: entries,
    addEntry: function (e) { var l = entries(); l.push(e); return set('entries', l); },
    deleteEntry: function (id) { set('entries', entries().filter(function (e) { return e.id !== id; })); },
    consent: function () { return get('consent', null); },
    setConsent: function (v) { return set('consent', v); },
    draft: function () { return get('draft', null); },
    setDraft: function (d) { return set('draft', d); },
    clearDraft: function () { del('draft'); },
    flag: function (name) { return !!get('flag.' + name, false); },
    setFlag: function (name, v) { return set('flag.' + name, !!v); },
    clearAll: function () {
      ['entries', 'consent', 'draft', 'flag.halfwayAsked'].forEach(del);
    }
  };
})();
