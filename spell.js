/* Eigene deutsche Rechtschreibprüfung, damit Fehler auf jedem Gerät und direkt auf dem Zettel zu sehen sind.
   Wörterbuch: lib/de.js, erzeugt aus igerman98 (GPL, siehe lib/de-lizenz.txt). Geprüft wird nur auf dem Gerät. */
const speller = (() => {
  /* Fachwörter, die im Wörterbuch fehlen. */
  const EXTRA = ('Abzweigdose Abzweigdosen Aderendhülse Aderendhülsen Aufputz Unterputz Hohlwand Hohlwanddose Schuko Wago Klemme Klemmen Patchfeld Patchkabel Netzwerkdose Dimmer Dimmers Jalousie Rollladen Rollläden Taster Tastern Wechselschalter Kreuzschalter Serienschalter ' +
    'Bewegungsmelder Präsenzmelder Rauchmelder Zählerschrank Unterverteilung Unterverteilungen Potentialausgleich Potenzialausgleich Erder Fundamenterder Leerrohr Leerrohre Kabelkanal Kabelkanäle Kabeltrasse Kabelrinne Kabelbinder Durchlauferhitzer Wechselrichter Wallbox Wallboxen Photovoltaik ' +
    'Sprechanlage Gegensprechanlage Klingelanlage Sat Schütz Schütze Stromstoßschalter Treppenlichtautomat Feuchtraum Nagelschelle Nagelschellen Dübel Kernbohrung Kernbohrungen Schlitz Schlitze Schlitzen Bohrhammer E-Check Messprotokoll Prüfprotokoll Notdienstpauschale Fahrkostenpauschale ' +
    'Azubi Azubis Lüfter Lüfters Lüftern Fehlersuche Verteiler Verteilern Schalter Schaltern Leitung Leitungen Steckdose Steckdosen Sicherung Sicherungen Lampe Lampen Leuchte Leuchten Heizung Keller Kabel Restarbeiten Kleinmaterial Baustrom Baustromverteiler Einbaustrahler Spot Spots Trafo Trafos Herdanschluss Herdanschlussdose Smarthome Router Repeater Gira Jung Hager Merten Berker Siemens Eltako Knx Leds Uvs Fi Stk Std Stck inkl exkl ca bzw usw evtl ggf lfm lfd mtr psch qmm inkl. ' +
    'abgemantelt abmanteln abisoliert abisolieren verdrahtet verdrahten verklemmt aufgelegt auflegen eingezogen eingeputzt eingegipst durchgemessen durchgeklingelt gestemmt geschlitzt angeklemmt anklemmen abgeklemmt abklemmen umgeklemmt umklemmen nachgezogen eingeblasen').split(' ');
  const words = new Map(), known = new Set(), rules = { S: new Map(), P: [] }, cache = new Map(), ideas = new Map(), own = new Set(); let ready = null, loaded = false;
  const lower = w => w.toLowerCase(), cap = w => w[0].toUpperCase() + w.slice(1);
  function load() {
    return ready ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'lib/de.js'; s.onload = ok; s.onerror = () => { ready = null; no(Error('Wörterbuch fehlt')); }; document.head.append(s); }).then(() => init(DE_DATA));
  }
  function init({ dic, aff }) {
    for (const line of aff.split('\n')) {
      const [type, flag, strip, add, cond] = line.split(' '), r = { flag, strip: strip === '0' ? '' : strip, add: add === '0' ? '' : add, cond: cond === '.' ? null : new RegExp(type === 'S' ? cond + '$' : '^' + cond) };
      if (type === 'P') rules.P.push(r); else rules.S.set(r.add, [...(rules.S.get(r.add) || []), r]);
    }
    for (const line of dic.split('\n')) { const [w, f = ''] = line.split('/'); words.set(w, (words.get(w) || '') + ' ' + f); }
    for (const w of EXTRA) known.add(w);
    loaded = true;
  }
  /* Stamm mit erlaubter Endung. h: nur mit Endung oder in Zusammensetzungen. */
  const stem = (w, flag) => { const f = words.get(w); return f !== undefined && (flag ? f.includes(flag) : f.split(' ').some((x, i) => i && !/[hod]/.test(x))); };
  const bare = w => {
    if (known.has(w) || stem(w)) return true;
    for (let n = 0; n <= 7 && n < w.length; n++) for (const r of rules.S.get(n ? w.slice(-n) : '') || []) { const s = w.slice(0, w.length - n) + r.strip; if (stem(s, r.flag) && (!r.cond || r.cond.test(s))) return true; }
    return false;
  };
  const form = w => bare(w) || rules.P.some(r => w.startsWith(r.add) && w.length > r.add.length + 2 && bareWith(w.slice(r.add.length), r.flag));
  const bareWith = (w, flag) => {
    if (stem(w, flag)) return true;
    for (let n = 1; n <= 7 && n < w.length; n++) for (const r of rules.S.get(w.slice(-n)) || []) { const s = w.slice(0, w.length - n) + r.strip; if (words.get(s)?.split(' ').some(f => f.includes(r.flag) && f.includes(flag)) && (!r.cond || r.cond.test(s))) return true; }
    return false;
  };
  /* Zusammensetzungen: vorn alles, was als Vorderglied taugt (auch mit Fugen-s), hinten ein Hauptwort. */
  const SHORT = new Set(['Bad', 'Tür', 'Bau', 'Uhr', 'Tor', 'Hof']);
  const front = w => { const c = cap(w), t = x => /[ij]/.test(words.get(x) || '') || known.has(x) || SHORT.has(x); return t(c) || t(w) || (w.length > 3 && (bare(c) || stem(w))) || (w.length > 4 && w.endsWith('s') && (known.has(c.slice(0, -1)) || /(ung|heit|keit|ion|tät|schaft|ing)s$/.test(w) && bare(c.slice(0, -1)))); };
  const joined = (w, depth = 0) => {      // w klein geschrieben
    for (let n = w.length - 3; n >= 3; n--) { if (!front(w.slice(0, n))) continue; const rest = w.slice(n); if (bare(cap(rest)) || depth < 2 && rest.length > 6 && joined(rest, depth + 1)) return true; }
    return false;
  };
  const pieces = w => { let best = 9; for (let n = w.length - 3; n >= 3; n--) if (front(w.slice(0, n))) { const rest = w.slice(n); if (known.has(cap(rest))) return 1; if (bare(cap(rest))) best = Math.min(best, Math.min(n, rest.length) > 4 ? 1.5 : 2); else if (best > 3 && rest.length > 6 && joined(rest, 1)) best = 3; } return best; };
  const WRONG = new Set(['kabel', 'kabbel', 'dose', 'leiter']);      // gibt es klein nur als seltene Form, gemeint ist das Hauptwort
  const single = w => {
    if (WRONG.has(w) || w === 'Kabbel') return own.has(lower(w));
    if (own.has(lower(w)) || form(w)) return true;
    if (w[0] !== lower(w[0])) { const l = lower(w); return form(l) || (w.length > 6 && joined(l)); }
    return false;
  };
  function ok(w) {
    if (!loaded || w.length < 3 || /\d/.test(w) || /[A-ZÄÖÜ]/.test(w.slice(1).replace(/-./g, ''))) return true;      // Kürzel, Typen und Maße
    if (!cache.has(w)) cache.set(w, single(w) || w.includes('-') && w.split('-').every(x => x.length < 3 || single(x) || single(cap(x)) || front(lower(x))));
    return cache.get(w);
  }
  /* Falsche Wörter mit ihrer Stelle im Text. Das Wort, das gerade getippt wird, bleibt außen vor (at = Cursor). */
  function check(text, at = -1) {
    const out = []; if (!loaded) return out;
    for (const m of String(text || '').matchAll(/[\p{L}\d][\p{L}\d.\-]*[\p{L}\d]|[\p{L}]/gu)) {
      const w = m[0]; if (/[a-zäöüß]\.[A-Za-z]/.test(w) || m.index + w.length === at || text[m.index + w.length] === '.' && w.length < 5) continue;
      if (!ok(w)) out.push({ w, at: m.index });
    }
    return out;
  }
  const SWAP = [['ss', 'ß'], ['ß', 'ss'], ['ae', 'ä'], ['oe', 'ö'], ['ue', 'ü'], ['k', 'ck'], ['ck', 'k'], ['f', 'v'], ['v', 'f'], ['z', 'tz'], ['tz', 'z'], ['i', 'ie'], ['ie', 'i'], ['e', 'ä'], ['ä', 'e'], ['eu', 'äu'], ['äu', 'eu'], ['ai', 'ei'], ['ei', 'ai'], ['ks', 'chs'], ['x', 'chs'], ['ph', 'f'], ['f', 'ph']];
  const suggest = w => { if (!loaded) return []; if (!ideas.has(w)) ideas.set(w, search(w)); return ideas.get(w); };
  function search(w) {
    const out = [], seen = new Set([w]);
    const upper = w[0] !== lower(w[0]), add = (x, far) => { if (x.length < 2 || seen.has(x)) return; seen.add(x); if (single(x)) out.push([x, far]); };
    const tryAll = (x, far = 0) => { add(x, far); add(upper ? lower(x) : cap(x), far); };
    add(cap(w), 0); if (!upper) for (let i = 3; i < w.length - 2; i++) if (form(w.slice(0, i)) && form(w.slice(i))) { out.push([w.slice(0, i) + ' ' + w.slice(i), 0]); break; }
    for (const [a, b] of SWAP) for (let i = w.indexOf(a); i >= 0; i = w.indexOf(a, i + 1)) tryAll(w.slice(0, i) + b + w.slice(i + a.length));
    for (let i = 0; i < w.length; i++) { if (w[i] === w[i + 1]) tryAll(w.slice(0, i) + w.slice(i + 1)); tryAll(w.slice(0, i) + w[i] + w.slice(i)); if (i + 1 < w.length) tryAll(w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2)); }
    for (let i = 0; i <= w.length; i++) { tryAll(w.slice(0, i) + w.slice(i + 1), 1); for (const c of 'enirstadhulgcmobwfkzpvjüäößyxq') { tryAll(w.slice(0, i) + c + w.slice(i), 1); if (i < w.length) tryAll(w.slice(0, i) + c + w.slice(i + 1), 1.2); } }
    /* Bekannte Wörter vor bloß möglichen Zusammensetzungen, wenige Teile vor vielen, gleicher Anfang und gleiche Schreibung zuerst. */
    const rank = ([x, far]) => far + (known.has(x) || known.has(cap(x)) ? -1 : x.includes(' ') || form(x) || form(lower(x)) ? 0 : pieces(lower(x))) + (lower(x[0]) === lower(w[0]) ? 0 : 1) + ((x[0] !== lower(x[0])) === upper ? 0 : .5);
    const best = []; for (const [, , x] of out.map((x, i) => [rank(x), i, x[0]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])) if (!best.some(y => lower(y) === lower(x))) best.push(x);
    return best.slice(0, 3);
  }
  const allow = l => { own.clear(); for (const w of l) for (const x of String(w).split(/[^\p{L}-]+/u)) if (x) own.add(lower(x)); cache.clear(); ideas.clear(); };
  return { load, init, check, suggest, allow, get on() { return loaded; } };
})();
