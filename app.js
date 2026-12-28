const $ = id => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const svg = (tag, at = {}) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
const two = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const deDay = d => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const monday = d => new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7);
function week(d) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - (d.getDay() + 6) % 7), j = new Date(t.getFullYear(), 0, 4);
  return 1 + Math.round(((t - j) / 864e5 - 3 + (j.getDay() + 6) % 7) / 7);
}

let store, sheets = [], templates = [], projects = [], hours = [], people = [], files = [], mailTo = '', mailFixed = false, myName = '', signature = null, ready = false;
let cur = null;      // { sheet, bytes, src, fields, pages, zoom }
let sel = null;      // { f: Feld } oder { i: Eintrag }
let tool = null, undo = [], dirty = false, timer, writing = null, lastDy = 30, openNr = 0, touched = 0;

function toast(t, ms = 5000) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, ms); }
function dialog(title, ...kids) { const d = $('dlg'); d.replaceChildren(el('h2', { textContent: title }), ...kids); if (!d.open) d.showModal(); return d; }
const closeBtn = (text = 'Abbrechen') => el('button', { type: 'button', textContent: text, onclick: () => $('dlg').close() });
const row = (...k) => el('div', { className: 'row' }, ...k);

/* ---------- Speichern ---------- */
function changed(remember) {
  if (remember) { undo.push(remember); if (undo.length > 60) undo.shift(); }
  dirty = true; cur.sheet.edited = Date.now(); $('saved').textContent = 'Wird gespeichert …'; clearTimeout(timer); timer = setTimeout(flush, 700); drawTools();
}
const state = () => JSON.stringify({ f: cur.sheet.f, i: cur.sheet.i });
async function flush() {
  clearTimeout(timer);
  while (writing) await writing;
  if (!dirty || !cur) return true;
  dirty = false; const { id, ...d } = structuredClone(cur.sheet); let ok = true;
  d.i = d.i.filter(i => i.k !== 'text' || i.t.trim());
  writing = store.put('sheets', id, d).catch(e => { console.warn(e); ok = false; });
  await writing; writing = null;
  if (!ok) { dirty = true; $('saved').textContent = 'Nicht gespeichert'; toast('Speichern hat nicht geklappt. Neuer Versuch in 10 Sekunden.'); clearTimeout(timer); timer = setTimeout(flush, 10000); }
  else if (!dirty) $('saved').textContent = 'Gespeichert';
  return ok;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/* ---------- Blatt öffnen und zeigen ---------- */
function closeSheet() {
  openNr++; cur?.src.destroy(); cur = sel = tool = null; undo = []; clearTimeout(timer);
  $('editor').hidden = true; $('work').hidden = false; $('view').replaceChildren(); drawWork();
}
async function leaveSheet() {
  if (cur) { select(null); if (!await flush()) return; }
  closeSheet();
}

async function openSheet(id) {
  const nr = ++openNr, sheet = structuredClone(sheets.find(s => s.id === id));
  $('dlg').close(); $('work').hidden = true; $('editor').hidden = false; $('edit').hidden = true; $('tools').replaceChildren();
  for (const x of ['down', 'mail', 'export']) $(x).hidden = true; $('title').value = sheet.name; $('title').disabled = true; $('view').replaceChildren(el('p', { textContent: 'PDF wird geöffnet …' }));
  let bytes, src, fields = [], pages = [];
  try {
    bytes = await store.read(sheet.asset); src = await readPdf(bytes);
    for (let n = 0; n < src.numPages; n++) {
      const page = await src.getPage(n + 1), vp = page.getViewport({ scale: 1 });
      pages.push({ page, w: vp.width, h: vp.height }); fields.push(...await pageFields(page, vp, n, sheet.layout));
      if (isJob(sheet.kind)) for (const f of fields) if (/^Baustelle Funktion/.test(f.name)) f.label = f.label.replace('Baustelle', 'Funktion');
      if (['woche', 'urlaub'].includes(sheet.kind)) moreDays(fields);
    }
  } catch (e) {
    console.warn(e); if (nr !== openNr) return; closeSheet(); return toast('Die PDF konnte nicht geladen werden. Bitte Verbindung prüfen und noch einmal öffnen.');
  }
  if (nr !== openNr) return src.destroy();
  cur?.src.destroy(); cur = { sheet, bytes, src, fields, pages, zoom: 1 }; undo = []; tool = null; dirty = false;
  for (const x of ['tools', 'down', 'mail', 'export']) $(x).hidden = false; $('title').disabled = false;
  $('title').value = sheet.name; $('saved').textContent = ''; drawTools();
  if (!speller.on && fields.some(isProse)) speller.load().then(() => { allowWords(); drawMarks(); if (isProse(sel?.f)) drawCal(); }).catch(e => console.warn(e));
  await layout();
  if (fields.some(f => f.calc)) toast('Diese PDF rechnet Summen sonst selbst aus. Hier trägst du sie bitte von Hand ein.', 8000);
}

let laying = 0;
async function layout() {
  const nr = ++laying, c = cur, v = $('view'), fit = v.clientWidth - 2 * parseFloat(getComputedStyle(v).paddingLeft);
  c.width = v.clientWidth;
  v.replaceChildren(...c.pages.map((p, n) => {
    const scale = Math.min(fit, 900) / p.w * c.zoom, box = el('div', { className: 'page' });
    box.style.width = p.w * scale + 'px'; box.style.height = p.h * scale + 'px';
    p.canvas = el('canvas'); p.svg = svg('svg', { viewBox: `0 0 ${p.w} ${p.h}` }); p.box = box; p.scale = scale;
    p.svg.addEventListener('click', e => tapPage(e, n)); box.append(p.canvas, p.svg); return box;
  }));
  drawMarks(); drawCal();
  for (const p of c.pages) {
    const s = Math.min(p.scale * Math.min(devicePixelRatio || 1, 3), Math.sqrt(12e6 / (p.w * p.h))), vp = p.page.getViewport({ scale: s });
    p.canvas.width = vp.width; p.canvas.height = vp.height;
    try { await p.page.render({ canvasContext: p.canvas.getContext('2d'), viewport: vp, annotationMode: 2 }).promise; } catch (e) { console.warn(e); }
    if (nr !== laying || c !== cur) return;
  }
}
const ro = new ResizeObserver(() => { if (cur && cur.width !== $('view').clientWidth) { clearTimeout(ro.t); ro.t = setTimeout(() => cur && layout(), 150); } });
ro.observe($('view'));

const valueOf = f => f.name in cur.sheet.f ? cur.sheet.f[f.name] : f.start;
function drawMarks() {
  if (!cur) return;
  cur.pages.forEach((p, n) => {
    p.svg.replaceChildren(); p.box.classList.toggle('place', !!tool);
    for (const f of cur.fields) if (f.page === n) p.svg.append(drawField(f));
    for (const i of cur.sheet.i) if (i.p === n) p.svg.append(drawItem(i));
  });
  fillHandle();
}
/* Ausfüllen wie in Excel: am Punkt unter dem Feld nach unten ziehen, die Zeilen darunter bekommen denselben Inhalt. */
function columnBelow(f) {
  const out = []; let last = f;
  for (const x of cur.fields.filter(x => x.page === f.page && x.kind === f.kind && !x.r && x.y > f.y + 1 && Math.abs(x.x - f.x) < 3 && Math.abs(x.w - f.w) < 3).sort((a, b) => a.y - b.y)) {
    if (x.y - (last.y + last.h) > last.h) break;      // Lücke: die Tabelle ist zu Ende
    out.push(x); last = x;
  }
  return out;
}
function fillHandle() {
  for (const p of cur.pages) p.box?.querySelector('.fill')?.remove();
  const f = sel?.f; if (!f || f.r || !['text', 'choice'].includes(f.kind) || !String(valueOf(f) || '').trim()) return;
  const below = columnBelow(f); if (!below.length) return;
  const p = cur.pages[f.page], h = el('button', { type: 'button', className: 'fill', ariaLabel: 'Nach unten ausfüllen: ziehen' });
  h.style.left = (f.x + f.w) * p.scale + 'px'; h.style.top = (f.y + f.h) * p.scale + 'px';
  h.onpointerdown = e => {
    e.preventDefault(); e.stopPropagation(); let to = [], moved = false;
    const v = $('view'), pop = $('cal'), mark = () => { for (const r of p.svg.querySelectorAll('.pull')) r.remove(); for (const x of to) p.svg.append(svg('rect', { class: 'pull', x: x.x, y: x.y, width: x.w, height: x.h })); };
    const move = m => {
      if (!moved && Math.abs(m.clientY - e.clientY) < 6) return;
      moved = true; if (pop) pop.hidden = true;
      const box = v.getBoundingClientRect(); if (m.clientY > box.bottom - 30) v.scrollTop += 12;
      const y = (m.clientY - p.box.getBoundingClientRect().top) / p.scale; to = below.filter(x => x.y + x.h / 2 < y); mark();
    };
    const end = m => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      touched = Date.now(); if (pop) pop.hidden = false;
      if (m.type === 'pointercancel') { to = []; return mark(); }
      if (!to.length) { mark(); if (!moved) toast('Den Punkt gedrückt halten und nach unten ziehen.'); return; }
      const b = state(), value = valueOf(f);
      for (const x of to) { cur.sheet.f[x.name] = value; if (cur.sheet.layout === 'aufmass') columnSum(x.name, cur.sheet.f); }
      select(null); changed(b); drawMarks(); toast(`${to.length} ${to.length === 1 ? 'Zeile' : 'Zeilen'} ausgefüllt. Zurück geht es mit „Rückgängig“.`);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  };
  p.box.append(h);
}
function drawField(f) {
  const g = svg('g', { class: 'fld' + (sel?.f === f ? ' on' : ''), tabindex: 0, role: f.kind === 'check' || f.kind === 'radio' ? f.kind === 'check' ? 'checkbox' : 'radio' : 'button', 'aria-label': f.label }), v = valueOf(f);
  g.append(svg('rect', { x: f.x, y: f.y, width: f.w, height: f.h }));
  if (f.kind === 'check' || f.kind === 'radio') {
    const on = f.kind === 'check' ? v : v === f.value, k = Math.min(f.w, f.h) * .7 / 11; g.setAttribute('aria-checked', !!on);
    if (on) g.append(svg('path', { class: 'ink', d: CHECK, 'stroke-width': 1.8, transform: `translate(${f.x + f.w * .15} ${f.y + f.h * .15}) scale(${k})` }));
  } else if (f.kind !== 'sign') {
    const shown = f.kind === 'choice' ? f.options.find(o => o.exportValue === v)?.displayValue ?? v : v;
    for (const l of fieldText(f, shown)) { const t = svg('text', { x: l.x, y: l.y, 'font-size': l.s }); t.textContent = l.t; g.append(t); }
    if (isProse(f)) g.append(...waves(f, shown));
  }
  if (f.r) g.setAttribute('transform', `translate(${f.ox} ${f.oy}) rotate(${-f.r})`);
  const act = e => { if (tool) return; e.stopPropagation(); tapField(f); };
  g.addEventListener('click', act); g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(e); } });
  return g;
}
/* ---------- Rechtschreibung ---------- */
/* Geprüft wird, wo man Sätze schreibt, also nicht bei Namen, Daten, Baustellen und Zahlen. */
const isProse = f => f?.kind === 'text' && !f.later && (/^(Bezeichnung \d+|Raum\/Stromkreis \d+)$/.test(f.label) || !cur?.sheet.layout && /arbeit|bemerk|material|tätig|grund/i.test(f.name) && !/mitarbeiter/i.test(f.name));
let ownWords = [];
const allowWords = () => speller.allow([...ownWords, myName, ...people.map(p => p.name), ...hours.flatMap(e => [e.who, e.boss]).filter(Boolean), ...ROLES, ...projects.flatMap(p => [p.name, p.client || '', p.address || ''])]);
/* Das Wort, das gerade getippt wird, ist noch nicht falsch. */
const typingAt = f => { const v = $('value'); return sel?.f === f && v && document.activeElement === v ? v.selectionStart : -1; };
function waves(f, text) {
  const now = typingAt(f), out = []; let from = 0;
  for (const l of fieldText(f, text)) {
    const start = Math.max(from, String(text).indexOf(l.t, from)); from = start + l.t.length; ruler.font = l.s + 'px Helvetica,Arial,sans-serif';
    for (const { w, at } of speller.check(l.t, now < 0 ? -1 : now - start)) {
      const x = l.x + ruler.measureText(l.t.slice(0, at)).width, end = x + ruler.measureText(w).width, y = l.y + l.s * .2; let d = `M${x} ${y}`;
      for (let i = 1; x + i * 1.5 < end + 1; i++) d += `L${x + i * 1.5} ${y + (i % 2 ? 1.3 : 0)}`;
      out.push(svg('path', { class: 'bad', d }));
    }
  }
  return out;
}
/* Vorschläge am Feld: antippen verbessert das Wort, "stimmt so" merkt es sich. */
function drawFixes(f) {
  const text = String(valueOf(f) || ''), bad = speller.check(text, typingAt(f)); if (!bad.length) return;
  const { w, at } = bad[0], done = () => { const v = $('value'); if (v) v.value = valueOf(f); drawMarks(); drawCal(); };
  const put = t => { const b = state(); cur.sheet.f[f.name] = text.slice(0, at) + t + text.slice(at + w.length); changed(b); done(); }, ideas = speller.suggest(w);
  placePop(el('div', { id: 'cal' }, el('p', { textContent: `„${w}“ ist vielleicht falsch geschrieben.` + (bad.length > 1 ? ` Noch ${bad.length - 1} weitere.` : '') }),
    el('div', { className: 'names' }, ...ideas.map(t => btn(t, () => put(t))), ...(ideas.length ? [] : [el('p', { textContent: 'Kein Vorschlag gefunden.' })])),
    el('div', { className: 'top' }, btn('Stimmt so', () => {
      if (!ownWords.some(x => sameName(x, w))) ownWords = [...ownWords, w]; allowWords(); done(); store.put('settings', 'words', { list: ownWords }).catch(nope);
    }), btn('Fertig', () => select(null)))), f);
}
function tapField(f) {
  if (f.kind === 'sign') return signField(f);
  if (f.kind === 'check' || f.kind === 'radio') { const b = state(); select(null); cur.sheet.f[f.name] = f.kind === 'check' ? !valueOf(f) : f.value; changed(b); drawMarks(); }
  else select({ f });
}

const measure = document.createElement('canvas').getContext('2d');
function boxOf(i) {
  if (i.k === 'text') { measure.font = i.s + 'px Helvetica,Arial,sans-serif'; return [i.x, i.y - i.s * .8, Math.max(measure.measureText(i.t).width, 14), i.s * 1.05]; }
  if (i.k === 'check') return [i.x, i.y, i.s, i.s * 9 / 11];
  return [i.x, i.y, i.w * i.s / 100, i.h * i.s / 100];
}
function drawItem(i) {
  const g = svg('g', { class: 'item' + (sel?.i === i ? ' on' : ''), tabindex: 0, role: 'button', 'aria-label': i.k === 'text' ? i.t : i.k === 'check' ? 'Haken' : 'Unterschrift' }), [x, y, w, h] = boxOf(i);
  const q = svg('g', i.r ? { transform: `rotate(${-i.r} ${i.x} ${i.y})` } : {}); g.append(q);
  q.append(svg('rect', { class: 'hit', x: x - 5, y: y - 5, width: w + 10, height: h + 10, rx: 2 }));
  if (i.k === 'text') { const t = svg('text', { x: i.x, y: i.y, 'font-size': i.s }); t.textContent = i.t; q.append(t); }
  else q.append(svg('path', { class: 'ink', d: i.k === 'check' ? CHECK : i.d, 'stroke-width': i.k === 'check' ? 1.8 : 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', transform: `translate(${i.x} ${i.y}) scale(${i.s / (i.k === 'check' ? 11 : 100)})` }));
  g.addEventListener('click', e => { if (!tool) e.stopPropagation(); });
  g.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); select({ i }); } });
  g.addEventListener('pointerdown', e => {
    if (tool) return;
    e.preventDefault(); const p = cur.pages[i.p], x0 = i.x, y0 = i.y, before = state(); let moved = false;
    const hold = i.k === 'sign' && setTimeout(() => { stop(); touched = Date.now(); if (cur?.sheet.i.includes(i)) signMenu(i); }, 550);
    const stop = () => { clearTimeout(hold); removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); };
    const move = m => {
      const dx = (m.clientX - e.clientX) / p.scale, dy = (m.clientY - e.clientY) / p.scale;
      if (!moved && Math.hypot(dx, dy) * p.scale < 5) return;
      moved = true; clearTimeout(hold); i.x = Math.min(Math.max(x0 + dx, 0), p.w - 5); i.y = Math.min(Math.max(y0 + dy, 0), p.h);
      g.setAttribute('transform', `translate(${i.x - x0} ${i.y - y0})`);
    };
    const end = () => {
      stop();
      touched = Date.now();
      if (moved) { if (sel?.i === i && sel.fromY != null) lastDy = Math.max(6, i.y - sel.fromY); changed(before); drawMarks(); } else select({ i });
    };
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  });
  g.addEventListener('contextmenu', e => { e.preventDefault(); if (i.k === 'sign') signMenu(i); });
  return g;
}

function tapPage(e, n) {
  const p = cur.pages[n], r = p.box.getBoundingClientRect(), x = (e.clientX - r.left) / p.scale, y = (e.clientY - r.top) / p.scale;
  if (!tool) return Date.now() - touched < 400 || select(null);
  const b = state(), t = tool; tool = null;
  const i = t === 'check' ? { k: 'check', s: 11, x: x - 5, y: y - 5 } : t === 'sign' ? { k: 'sign', ...armed, s: 14000 / armed.w, x, y: y - armed.h * 70 / armed.w }
    : { k: 'text', t: t === 'date' ? deDay(new Date()) : '', s: 11, x, y: y + 4 };
  i.p = n; cur.sheet.i.push(i); changed(b); select({ i });
}

/* ---------- Leisten ---------- */
function drawTools() {
  if (!cur) return;
  const b = (text, on, more = {}) => el('button', { type: 'button', textContent: text, onclick: on, ...more });
  const t = (text, k) => b(text, () => pick(k), { ariaPressed: String(tool === k) });
  // Text, Datum und Haken nur bei PDFs ohne Felder, sonst tippt man direkt in die Felder.
  $('tools').replaceChildren(...(cur.fields.length ? [] : [t('Text', 'text'), t('Datum', 'date'), t('Haken', 'check')]), t('Unterschrift', 'sign'), ...(hasHours(cur.sheet) ? [b('Stunden neu übernehmen', refreshHours)] : []),
    b('Rückgängig', () => { const s = undo.pop(); if (!s) return; Object.assign(cur.sheet, JSON.parse(s)); $('title').value = cur.sheet.name; sel = null; drawEdit(); changed(); drawMarks(); }, { disabled: !undo.length }),
    b('−', () => zoom(1 / 1.4), { ariaLabel: 'Verkleinern' }), b('+', () => zoom(1.4), { ariaLabel: 'Vergrößern' }), penButton('size'), penButton('color'));
}
/* Schriftgröße und -farbe direkt am Blatt: zwei kleine Knöpfe mit Dropdown. Gilt wie in den Einstellungen für alle Zettel. */
function penButton(key) {
  const color = key === 'color', btnEl = el('button', { type: 'button', className: 'penbtn', ariaLabel: color ? 'Schriftfarbe' : 'Schriftgröße', ariaHasPopup: 'menu' });
  btnEl.append(color ? el('span', { className: 'dot' }) : 'Aa', ' ▾');
  btnEl.onclick = () => {
    const open = $('penmenu'), same = open?.dataset.key === key; open?.remove(); if (same) return;
    const all = color ? PENS : SIZES, menu = el('div', { id: 'penmenu', role: 'menu' });
    menu.dataset.key = key;
    if (!color) sizeSlider(menu);
    else menu.append(...Object.entries(all).map(([k, [name, hex]]) => {
      const item = el('button', { type: 'button', role: 'menuitemradio', ariaChecked: String(pen[key] === k), onclick: () => { menu.remove(); choosePen(key, k); } });
      if (color) { const d = el('span', { className: 'dot' }); d.style.background = hex; item.append(d); }
      item.append(name, el('span', { className: 'tickmark', textContent: pen[key] === k ? '✓' : '' })); return item;
    }));
    document.body.append(menu);
    const r = btnEl.getBoundingClientRect(); menu.style.top = r.bottom + 4 + 'px'; menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  };
  return btnEl;
}
/* Größe als Schieber: beim Ziehen sieht man die Wirkung sofort, gespeichert wird beim Loslassen. */
function sizeSlider(menu) {
  const num = el('b', { textContent: SIZES[pen.size]?.[1] || 'Standard' }), range = el('input', { type: 'range', id: 'pen-range', min: 7, max: 14, step: 1, value: SIZES[pen.size]?.[1] || 9, ariaLabel: 'Schriftgröße' });
  range.oninput = () => { num.textContent = range.value; choosePen('size', 'p' + range.value, false); };
  range.onchange = () => choosePen('size', 'p' + range.value);
  const std = el('button', { type: 'button', textContent: 'Standard', onclick: () => { num.textContent = 'Standard'; range.value = 9; choosePen('size', 'normal'); } });
  menu.append(el('div', { className: 'penrow' }, range, num), std);
}
function choosePen(key, value, save = true) {
  const d = { color: pen.color, size: SIZES[pen.size] ? pen.size : 'normal', [key]: value }; setPen(d);
  if (cur) sized(cur.fields);
  settings = [...settings.filter(s => s.id !== 'pen'), { id: 'pen', ...d }]; drawMarks();
  if (save) store.put('settings', 'pen', d).catch(nope);
}
addEventListener('pointerdown', e => { if (!e.target.closest?.('#penmenu, .penbtn')) $('penmenu')?.remove(); }, true);
function pick(k) {
  select(null);
  if (k === 'sign' && tool !== k) return signature ? dialog('Unterschrift', el('div', { className: 'stack' },
    el('button', { className: 'main', textContent: 'Gespeicherte Unterschrift einsetzen', onclick: () => { $('dlg').close(); armed = signature; arm('sign'); } }), el('button', { textContent: 'Neu zeichnen', onclick: () => signPad(useOwn) }), el('button', { textContent: 'Andere Person unterschreibt', onclick: () => signPad(s => { armed = s; arm('sign'); }) }), el('button', { textContent: 'Gespeicherte Unterschrift löschen', onclick: () => { $('dlg').close(); forgetOwn(); } })), row(closeBtn())) : signPad(useOwn);
  arm(tool === k ? null : k);
}
function arm(k) { tool = k; drawTools(); drawMarks(); if (k) toast('Tippe auf die Stelle im Blatt.', 2500); }
function zoom(k) {
  const v = $('view'), fx = (v.scrollLeft + v.clientWidth / 2) / v.scrollWidth, fy = (v.scrollTop + v.clientHeight / 2) / v.scrollHeight;
  cur.zoom = Math.min(4, Math.max(1, cur.zoom * k)); layout(); v.scrollLeft = fx * v.scrollWidth - v.clientWidth / 2; v.scrollTop = fy * v.scrollHeight - v.clientHeight / 2;
}

function select(s) {
  if (!cur) return;
  if (sel?.i && sel.i !== s?.i && sel.i.k === 'text' && !sel.i.t.trim()) cur.sheet.i = cur.sheet.i.filter(x => x !== sel.i);
  sel = s; drawTools(); drawMarks(); drawEdit();
}
/* Kalender unter einem Datumsfeld. Eigener Kalender, weil der des Browsers sich hier nicht von selbst öffnen lässt. */
/* Wochenzettel: Nach Zeile 6 geht es unten in der Materialtabelle weiter. Menge ist dann das Datum,
   Bezeichnung die Baustelle und Einzelpreis (genau unter "Std.") die Stunden. */
const LATER = [[/^MengeRow(\d+)$/, 'Datum'], [/^Einheit Bezeichnung.*Row(\d+)$/, 'Baustelle'], [/^MitarbeiterMaterialRow(\d+)$/, 'Mitarbeiter'], [/^EinzelpreisRow(\d+)$/, 'Std']];
function moreDays(fields) {
  for (const f of fields) for (const [test, name] of LATER) { const m = f.name.match(test); if (m) { f.later = name; f.label = `${name} ${+m[1] + 6}`; } }
}
const isDate = f => f?.kind === 'text' && (f.later === 'Datum' || /datum/i.test(f.name) || f.name === 'Woche vom' || f.name === 'bis');
let calMonth = null;
function drawCal() {
  $('cal')?.remove(); const f = sel?.f; if (!cur || !f) return;
  if (isRole(f)) return drawRoles(f);
  if (isSite(f) || isStaff(f) || isHead(f)) return drawChoice(f);
  if (isProse(f)) return drawFixes(f);
  if (!isDate(f)) return;
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?$/.exec(String(valueOf(f)).trim()), base = fromIso(cur.sheet.day);
  const value = m ? new Date(m[3] ? +m[3] + (m[3].length === 2 ? 2000 : 0) : base.getFullYear(), m[2] - 1, +m[1]) : null;
  calMonth ||= new Date((value || base).getFullYear(), (value || base).getMonth(), 1);
  const cal = el('div', { id: 'cal' }), step = n => { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1); drawCal(); };
  const set = t => { const b = state(); cur.sheet.f[f.name] = t; leave(f, t); changed(b); drawMarks(); };
  const cell = d => { const k = isoDay(d), b = btn(d.getDate(), () => set(deDay(d)), { ariaLabel: deDay(d) });
    b.className = [d.getMonth() !== calMonth.getMonth() && 'other', k === isoDay(new Date()) && 'today', value && k === isoDay(value) && 'on'].filter(Boolean).join(' '); return b; };
  const first = monday(calMonth);
  cal.append(el('div', { className: 'top' }, btn('‹', () => step(-1), { ariaLabel: 'Voriger Monat' }), el('strong', { textContent: calMonth.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) }), btn('›', () => step(1), { ariaLabel: 'Nächster Monat' })),
    el('div', { className: 'grid' }, ...['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(t => el('span', { textContent: t })), ...Array.from({ length: 42 }, (_, i) => cell(plus(first, i)))),
    el('div', { className: 'top' }, btn('Leeren', () => set('')), backButton(f), btn('Heute', () => set(deDay(new Date())))));
  placePop(cal, f);
}
/* Baustelle: ein Projekt wählen. Mitarbeiter: einen Kollegen wählen. Beides mit Suche. */
const isSite = f => f?.kind === 'text' && cur?.sheet.kind !== 'urlaub' && (f.later === 'Baustelle' || /^(baustelle|bauvorhaben)/i.test(f.name));
const isStaff = f => f?.kind === 'text' && cur?.sheet.kind !== 'urlaub' && /mitarbeiter/i.test(f.name);
/* Baustellenzettel, Extrastunden, Notdienst und Kundendienst: in der Spalte "Baustelle / Funktion" steht die Funktion, beim Wochenzettel die Baustelle. */
const ROLES = ['Monteur', 'Azubi', 'Meister', 'Praktikant', 'Techniker'];
const isRole = f => f?.kind === 'text' && /^Baustelle Funktion/.test(f.name) && isJob(cur?.sheet.kind);
/* Stellt das Feld so wieder her, wie es beim Öffnen der Auswahl war. */
function backButton(f) {
  sel.before ??= valueOf(f);
  return btn('Abbrechen', () => { if (sel.before !== valueOf(f)) { const b = state(); cur.sheet.f[f.name] = sel.before; changed(b); drawMarks(); } select(null); });
}
function drawRoles(f) {
  const write = t => { const b = state(); cur.sheet.f[f.name] = t; leave(f, t); changed(b); drawMarks(); }, now = valueOf(f);
  const pop = el('div', { id: 'cal' }, el('div', { className: 'names' }, ...ROLES.map(t => btn((t === now ? '✓ ' : '') + t, () => write(t), { ariaPressed: String(t === now) }))),
    el('div', { className: 'top' }, btn('Leeren', () => write('')), backButton(f), btn('Fertig', () => select(null))));
  placePop(pop, f);
}
/* Kunde auf diesen Zetteln: Das gewählte Projekt füllt den ganzen Kopf, und der Zettel gehört dann dazu. */
const isHead = f => f?.name === 'Anschrift' && f.label === 'Kunde' && isJob(cur?.sheet.kind) && !noProject(cur.sheet.kind);
function useProject(p, f) {
  const s = cur.sheet, b = JSON.stringify({ f: s.f, i: s.i, project: s.project || '', name: s.name });
  Object.assign(s.f, isHead(f) ? headOf(s.kind, p) : { [f.name]: [p.name, p.address].filter(Boolean).join(', ') });
  if (s.day && s.name === autoName(s.kind, project(s.project)?.name, s.day)) s.name = autoName(s.kind, p.name, s.day);
  s.project = p.id; $('title').value = s.name; select(null); changed(b); drawMarks();
}
function drawChoice(f) {
  const head = isHead(f) || /^bauvorhaben/i.test(f.name), site = head || isSite(f), pop = el('div', { id: 'cal' }), list = el('div', { className: 'names' }), chosen = () => splitNames(valueOf(f));
  const search = el('input', { id: 'c-search', type: 'search', autocomplete: 'off', placeholder: site ? 'Projekt suchen' : 'Mitarbeiter suchen', ariaLabel: site ? 'Projekt suchen' : 'Mitarbeiter suchen' });
  const write = t => { const b = state(); cur.sheet.f[f.name] = t; if (site) leave(f, t); changed(b); drawMarks(); if (!site) { const v = $('value'); if (v) v.value = t; fill(); } };
  /* Je Feld nur ein Name: ein anderer ersetzt ihn, derselbe noch einmal nimmt ihn weg. */
  const toggle = n => { search.value = ''; write(sameName(valueOf(f) || '', n) ? '' : n); };
  const create = async name => {
    try {
      if (!site) { const n = await keepName(name); search.value = ''; if (sel?.f === f && !sameName(valueOf(f) || '', n)) toggle(n); return; }
      const id = newId(), p = { name, made: Date.now() }; await store.put('projects', id, p); if (!project(id)) projects.push({ ...p, id }); if (sel?.f === f) head ? useProject({ ...p, id }, f) : write(name);
    } catch (e) { nope(e); }
  };
  const fill = () => {
    const q = search.value.trim().replace(/,/g, site ? ',' : ' '), all = (site ? projects : people).slice().sort((x, y) => x.name.localeCompare(y.name, 'de')), hits = all.filter(x => (x.name + ' ' + (site && x.client || '')).toLowerCase().includes(q.toLowerCase()));
    list.replaceChildren(...hits.map(x => {
      if (site) return btn(x.name + (head && x.client && !sameName(x.client, x.name) ? ' · ' + x.client : ''), () => head ? useProject(x, f) : write(x.name));
      const on = chosen().some(n => sameName(n, x.name)); return btn((on ? '✓ ' : '') + x.name, () => toggle(x.name), { ariaPressed: String(on) });
    }));
    if (q && !all.some(x => sameName(x.name, q))) list.append(btn(site ? `„${q}“ als neues Projekt anlegen` : `„${q}“ neu hinzufügen`, () => create(q), { className: 'fresh-name' }));
    if (!list.children.length) list.append(el('p', { textContent: site ? 'Noch keine Projekte. Tippe einen Namen ein, um eines anzulegen.' : 'Noch keine Namen. Tippe einen ein, um ihn hinzuzufügen.' }));
    if (pop.isConnected) placePop(pop, f);
  };
  /* Fertig: Getipptes kommt so ins Feld, ohne es in der Liste anzulegen. Abbrechen: Feld wie vor dem Öffnen. */
  const set = t => { if (t === valueOf(f)) return; const b = state(); cur.sheet.f[f.name] = t; changed(b); drawMarks(); const v = $('value'); if (v) v.value = t; };
  const done = () => {
    const typed = search.value.trim(), known = (site ? projects : people).find(x => sameName(x.name, typed)), text = known?.name || typed;
    if (text) set(text);
    select(null);
  };
  search.oninput = fill; search.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); if (!search.value.trim()) return; const hit = list.querySelector('button:not(.fresh-name)'); hit ? hit.click() : done(); } };      // Eingabetaste legt nie neu an
  pop.append(search, list, el('div', { className: 'top' }, btn('Leeren', () => write('')), backButton(f), btn('Fertig', done))); fill(); placePop(pop, f);
}
/* Auswahl neben das Feld setzen, immer im sichtbaren Bereich. */
function placePop(cal, f) {
  cal.onkeydown = e => { if (e.key === 'Escape') select(null); };
  const p = cur.pages[f.page], v = $('view'), [x, y] = onPage(f, f.x, f.y), h = f.r ? 0 : f.h; if (cal.parentNode !== p.box) p.box.append(cal);
  const left = v.scrollLeft - (p.box.offsetLeft - v.offsetLeft), top = v.scrollTop - (p.box.offsetTop - v.offsetTop);      // sichtbarer Ausschnitt in der Seite
  const below = (y + h) * p.scale + 4, above = y * p.scale - cal.offsetHeight - 4;
  cal.style.left = Math.max(left + 4, Math.min(x * p.scale, left + v.clientWidth - cal.offsetWidth - 8)) + 'px';
  cal.style.top = (below + cal.offsetHeight > top + v.clientHeight && above >= top ? above : Math.max(top + 4, Math.min(below, top + v.clientHeight - cal.offsetHeight - 4))) + 'px';
}
/* Reihenfolge der Felder: der Reihe nach, bei "Bezeichnung 1, 2, 3 …" Zeile für Zeile nach unten. */
const isLine = f => f?.kind === 'text' && /^Bezeichnung \d+$/.test(f.label);
function neighbour(f, by) {
  const days = cur.fields.some(x => x.later), typed = cur.fields.filter(x => (x.kind === 'text' || x.kind === 'choice') && (x === f || !days || !/^(Einheit|Gesamtpreis)/.test(x.label))), lines = typed.filter(isLine);
  return (isLine(f) && lines[lines.indexOf(f) + by]) || typed[typed.indexOf(f) + by];
}
function goField(f) {
  if (!f) return select(null);
  select({ f }); show(f); drawCal();
  if (!matchMedia('(pointer:coarse)').matches) $('c-search')?.focus({ preventScroll: true });
}
const leave = (f, value) => value ? goField(neighbour(f, 1)) : select(null);
function onTab(e) {
  if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || !sel?.f || $('dlg').open) return;
  const to = neighbour(sel.f, e.shiftKey ? -1 : 1); if (to) { e.preventDefault(); goField(to); }
}
document.addEventListener('keydown', onTab);
/* Ist die Zeile voll, geht es in der nächsten weiter, solange die leer ist. Die Schrift bleibt gleich groß. */
const runsOn = f => f?.kind === 'text' && !f.later && /^(Bezeichnung \d+|Raum\/Stromkreis \d+)$/.test(f.label);
function flow(f, inp) {
  if (!runsOn(f) || inp.selectionStart !== inp.value.length) return;
  let at = f, text = inp.value;
  while (full(at, text.trimEnd())) {
    const next = columnBelow(at)[0]; if (!next || String(valueOf(next) || '').trim()) break;
    let cut = text.trimEnd().length; do cut = text.lastIndexOf(' ', cut - 1); while (cut > 0 && full(at, text.slice(0, cut).trimEnd()));
    /* Ein einziges zu langes Wort wird mitten durchgebrochen. */
    if (cut <= 0) { cut = text.length - 1; while (cut > 1 && full(at, text.slice(0, cut))) cut--; }
    cur.sheet.f[at.name] = text.slice(0, cut).trimEnd(); text = text.slice(cut).trimStart(); at = next; cur.sheet.f[at.name] = text;
  }
  if (at === f) return null;
  while (text && full(at, text.trimEnd())) text = text.slice(0, -1);      // unten ist kein Platz mehr
  cur.sheet.f[at.name] = text; return at;
}
/* Über den Rand des Felds hinaus lässt sich nicht schreiben. Löschen geht immer. */
function stopAtEdge(f, inp, was) {
  let t = inp.value; if (t.length <= was.length || !full(f, t)) return;
  if (t.startsWith(was)) { while (t.length > was.length && full(f, t)) t = t.slice(0, -1); } else t = was;
  inp.value = cur.sheet.f[f.name] = t; toast('Das Feld ist voll.', 2500);
}
function drawEdit() {
  calMonth = null; drawCal();
  const touchy = matchMedia('(pointer:coarse)').matches;      // auf dem Handy würde die Tastatur die Auswahl verdecken
  const bar = $('edit'); bar.hidden = !sel; $('tools').hidden = !!sel; bar.replaceChildren(); if (!sel) return;
  const before = state(); let first = true; const touch = () => { changed(first ? before : null); first = false; drawMarks(); };
  const b = (text, on, label) => el('button', { type: 'button', textContent: text, onclick: on, ariaLabel: label || text });
  let inp;
  if (sel.f) {
    const f = sel.f;
    if (f.kind === 'choice') { inp = el('select', {}, el('option', { value: '', textContent: '' }), ...f.options.map(o => el('option', { value: o.exportValue, textContent: o.displayValue }))); inp.value = valueOf(f); }
    else { inp = el(f.multi ? 'textarea' : 'input', { value: valueOf(f), autocomplete: 'off' }); if (f.max && !isLine(f)) inp.maxLength = f.max; }
    inp.id = 'value'; inp.oninput = () => { const was = String(valueOf(f) || ''); cur.sheet.f[f.name] = inp.value; const on = flow(f, inp); if (!on && f.kind === 'text') stopAtEdge(f, inp, was); if (cur.sheet.layout === 'aufmass') columnSum(f.name, cur.sheet.f); touch(); if (on) { goField(on); const v = $('value'); v.setSelectionRange(v.value.length, v.value.length); return; } if (isDate(f) || isSite(f) || isStaff(f) || isHead(f) || isProse(f)) { calMonth = null; drawCal(); } };
    const next = neighbour(f, 1);
    bar.append(el('label', { htmlFor: 'value', textContent: f.label, title: f.label }), inp);
    if (next) bar.append(el('button', { className: 'main', textContent: 'Weiter' }));
    bar.onsubmit = e => { e.preventDefault(); goField(next); };
  } else {
    const i = sel.i;
    if (i.k === 'text') { inp = el('input', { id: 'value', value: i.t, autocomplete: 'off', ariaLabel: 'Text', placeholder: 'Text eingeben' }); inp.oninput = () => { i.t = inp.value; touch(); }; bar.append(inp); }
    const size = k => () => { i.s = Math.min(i.k === 'sign' ? 100000 / i.w * 5 : 60, Math.max(i.k === 'sign' ? 3000 / i.w : 5, i.s * k)); touch(); };
    if (i.k === 'sign') bar.append(b('Neu zeichnen', () => redrawSign(i)));
    bar.append(b('A−', size(1 / 1.12), 'Kleiner'), b('A+', size(1.12), 'Größer'),
      b('Darunter kopieren', () => { if (i.k === 'text' && !i.t.trim()) return; const s = state(), c = { ...i, y: Math.min(i.y + lastDy, cur.pages[i.p].h) }; cur.sheet.i.push(c); changed(s); select({ i: c, fromY: i.y }); }),
      b('Löschen', () => { const s = state(); cur.sheet.i = cur.sheet.i.filter(x => x !== i); sel = null; changed(s); select(null); }));
    bar.onsubmit = e => { e.preventDefault(); select(null); };
  }
  if (inp) {      // Rechtschreibprüfung des Geräts auf Deutsch, nicht bei Datum, Namen und Projekten
    const f = sel.f; inp.lang = 'de'; inp.spellcheck = !(f && (isProse(f) && speller.on || isDate(f) || isSite(f) || isStaff(f) || isHead(f)));
  }
  bar.append(b('Fertig', () => select(null))); bar.scrollLeft = 0;
  if (sel.f && $('c-search')) { if (!touchy) $('c-search').focus({ preventScroll: true }); }
  else if (inp && !((isDate(sel.f) || isRole(sel.f)) && touchy)) { inp.focus({ preventScroll: true }); if (inp.select) inp.select(); }
}
function show(f) {
  const v = $('view'), p = cur.pages[f.page], [fx, fy] = onPage(f, f.x, f.y), y = p.box.offsetTop - v.offsetTop + fy * p.scale, x = p.box.offsetLeft - v.offsetLeft + fx * p.scale;
  if (y < v.scrollTop + 20 || y > v.scrollTop + v.clientHeight * .45) v.scrollTop = y - v.clientHeight * .25;
  if (x < v.scrollLeft || x + f.w * p.scale > v.scrollLeft + v.clientWidth) v.scrollLeft = x - 30;
}

/* ---------- Unterschrift ---------- */
let armed = null;      // Unterschrift, die als Nächstes gesetzt wird
async function keepOwn(s) {
  signature = s;
  try { await store.put('settings', 'signature', s); } catch { toast('Die Unterschrift gilt nur für jetzt, Speichern hat nicht geklappt.'); }
}
function useOwn(s) { armed = s; arm('sign'); keepOwn(s); }
/* Tipp auf ein Unterschriftsfeld: eigene Unterschrift einsetzen, beim Kunden immer frisch zeichnen. */
function signField(f) {
  select(null);
  const put = s => {
    const k = Math.min((f.w - 4) / s.w, (f.h - 2) / s.h), [x, y] = onPage(f, f.x + (f.w - s.w * k) / 2, f.y + f.h - 1 - s.h * k), b = state();
    const i = { k: 'sign', ...s, s: k * 100, x, y, p: f.page }; if (f.r) i.r = f.r;
    cur.sheet.i.push(i); changed(b); select({ i });
  };
  if (f.other) signPad(put, f.label); else if (signature) put(signature); else signPad(s => { put(s); keepOwn(s); }, f.label);
}
/* Eine gesetzte Unterschrift neu zeichnen oder löschen (lange drücken oder antippen). */
const isOwnSign = i => !!signature && i.d === signature.d;
function redrawSign(i) {
  select(null); const own = isOwnSign(i);
  signPad(s => {
    const b = state(), w = i.w * i.s / 100, h = i.h * i.s / 100, k = Math.min(w / s.w, h / s.h);
    if (!i.r) { i.x += (w - s.w * k) / 2; i.y += h - s.h * k; }
    Object.assign(i, s, { s: k * 100 }); changed(b); drawMarks(); if (own) keepOwn(s);
  });
}
async function forgetOwn() {
  signature = null; settings = settings.filter(s => s.id !== 'signature');
  try { await store.del('settings', 'signature'); toast('Die gespeicherte Unterschrift ist gelöscht.'); } catch (e) { nope(e); }
}
function signMenu(i) {
  select(null);
  const act = (text, fn, main) => el('button', { type: 'button', textContent: text, className: main ? 'main' : '', onclick: () => { $('dlg').close(); fn(); } });
  const remove = () => { const s = state(); cur.sheet.i = cur.sheet.i.filter(x => x !== i); changed(s); drawMarks(); };
  dialog('Unterschrift', el('div', { className: 'stack' }, act('Neu zeichnen', () => redrawSign(i), true), act('Vom Zettel löschen', remove),
    ...(isOwnSign(i) ? [act('Löschen und nicht mehr speichern', () => { remove(); forgetOwn(); })] : [])), row(closeBtn()));
}
function signPad(use, title = 'Unterschrift zeichnen') {
  const pad = svg('svg', { id: 'pad' }), strokes = []; let now = null;
  const pt = e => { const r = pad.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * 10) / 10, Math.round((e.clientY - r.top) * 10) / 10]; };
  const d = (s, ox = 0, oy = 0) => s.map(([x, y], n) => (n ? 'L' : 'M') + (x - ox).toFixed(1) + ' ' + (y - oy).toFixed(1)).join('');
  pad.addEventListener('pointerdown', e => { e.preventDefault(); pad.setPointerCapture(e.pointerId); now = { s: [pt(e)], path: svg('path', { class: 'ink', 'stroke-width': 2.4 }) }; strokes.push(now); pad.append(now.path); });
  pad.addEventListener('pointermove', e => { if (!now) return; const q = pt(e), l = now.s.at(-1); if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 1.2) { now.s.push(q); now.path.setAttribute('d', d(now.s)); } });
  for (const x of ['pointerup', 'pointercancel']) pad.addEventListener(x, () => now = null);
  dialog(title, pad, row(closeBtn(), el('button', { textContent: 'Leeren', onclick: () => { strokes.length = 0; pad.replaceChildren(); } }),
    el('button', { className: 'main', textContent: 'Übernehmen', onclick: () => {
      const real = strokes.map(s => s.s).filter(s => s.length > 1), all = real.flat(); if (!all.length) return toast('Bitte zuerst unterschreiben.');
      const xs = all.map(q => q[0]), ys = all.map(q => q[1]), ox = Math.min(...xs), oy = Math.min(...ys);
      $('dlg').close(); use({ d: real.map(s => d(s, ox, oy)).join(''), w: Math.max(10, Math.max(...xs) - ox), h: Math.max(4, Math.max(...ys) - oy) });
    } })));
}

/* ---------- Kopfzeile ---------- */
$('back').onclick = leaveSheet;
$('up').onclick = () => go('projekte');
document.querySelector('.burger').onclick = () => document.body.classList.add('menu');
$('title').onchange = () => { cur.sheet.name = $('title').value.trim() || cur.sheet.name; $('title').value = cur.sheet.name; changed(); };
$('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) importPdf({ name: f.name.replace(/\.pdf$/i, ''), kind: fileFor.kind }, new Uint8Array(await f.arrayBuffer()), fileFor); };
$('export').onclick = () => {
  select(null); const { sheet } = cur, old = files.filter(f => f.sheet === sheet.id).sort((a, b) => b.made - a.made)[0], known = project(sheet.project)?.id || project(old?.project)?.id;
  if (known || old || noProject(sheet.kind)) return askName(known || '');
  const p = projectPick(''), save = btn('Sichern', async () => { try { const id = await p.get(); $('dlg').close(); askName(id); } catch (x) { typeof x === 'string' ? toast(x) : nope(x); } }, { className: 'main' });
  dialog('In welchem Ordner sichern?', p.box, row(closeBtn(), save));
};
/* Aktuellen Stand als PDF erstellen, ohne ihn im Ordner abzulegen. */
async function currentPdf(use) {
  select(null); const { sheet, bytes, src, fields } = cur; $('down').disabled = $('mail').disabled = true;
  try {
    const r = await exportPdf(bytes, src, fields, sheet.f, sheet.i); if (r.lost.size) toast('Diese Zeichen kennt die Schrift nicht: ' + [...r.lost].join(' '));
    await use(sheet.name, r.bytes);
  } catch (e) { console.warn(e); toast('Die PDF konnte nicht erstellt werden.'); }
  finally { $('down').disabled = $('mail').disabled = false; }
}
const ICONS = { down: 'M12 4v11M7 11l5 5 5-5M5 20h14', mail: 'M3 6h18v12H3zM3 7l9 7 9-7' };
const icon = k => { const s = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); s.append(svg('path', { d: ICONS[k] })); return s; };
$('down').append(icon('down')); $('mail').append(icon('mail'));
$('down').onclick = () => currentPdf(loadDown); $('mail').onclick = () => currentPdf(mailDialog);
/* Die Seite darf selbst keine Mail mit Anhang öffnen. Handy und Tablet: dasselbe Menü wie beim Laden, Mail hängt die PDF dort an.
   Computer: PDF laden und E-Mail öffnen in einem Klick; nur ohne bekannte Adresse wird einmal danach gefragt. */
function mailDialog(name, bytes) {
  if (matchMedia('(pointer:coarse)').matches) { toast('Wähle im Menü „Mail“. Die PDF hängt dann schon an.', 6000); return loadDown(name, bytes); }
  if (mailTo) return openMail(mailTo, name, bytes);
  const to = el('input', { id: 'm-to', type: 'email', autocomplete: 'email', placeholder: 'name@firma.de' });
  dialog('An welche Adresse?', el('label', {}, 'E-Mail-Adresse', to), el('p', { textContent: 'Die App merkt sich die Adresse. Ändern kannst du sie in den Einstellungen.' }), row(closeBtn(), btn('E-Mail öffnen', () => {
    const t = to.value.trim(); if (!t || !to.checkValidity()) return toast('Bitte eine richtige E-Mail-Adresse eintragen.');
    mailTo = t; mailFixed = true; store.put('settings', 'mail', { to: t, fixed: true }).catch(e => console.warn(e)); $('dlg').close(); openMail(t, name, bytes);
  }, { className: 'main' })));
}
function openMail(to, name, bytes) {
  const link = el('a', { target: '_blank', rel: 'noopener', href: `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?subject=${encodeURIComponent(name)}&body=${encodeURIComponent('Hallo,\r\n\r\nanbei ' + name + ' als PDF.\r\n')}` });
  document.body.append(link); link.click(); link.remove(); loadDown(name, bytes);
  toast('Die PDF liegt im Download-Ordner. Zieh sie von dort in die E-Mail.', 9000);
}
/* Gibt es den Namen im Ordner schon, entscheidet der Nutzer: überschreiben oder umbenennen. */
function askName(proj) {
  const name = cur.sheet.name, twin = fileNamed(proj, name); if (!twin) return keepPdf(proj, name);
  const n = el('input', { id: 'f-name', value: freeName(proj, name), autocomplete: 'off' });
  dialog('Schon im Ordner', el('p', { textContent: `„${name}.pdf“ gibt es im Ordner „${folderName(folderOf(proj, kindOf(cur.sheet)))}“ schon, gesichert am ${deDay(new Date(twin.made))}.` }), el('label', {}, 'Neuer Name', n),
    row(closeBtn(), btn('Überschreiben', () => { $('dlg').close(); keepPdf(proj, name, twin); }), btn('Umbenennen', () => {
      const t = n.value.trim(); if (!t) return toast('Bitte einen Namen eintragen.'); if (fileNamed(proj, t)) return toast('Diesen Namen gibt es im Ordner auch schon.');
      $('dlg').close(); keepPdf(proj, t);
    }, { className: 'main' })));
}
/* Fertige PDF erstellen und im Projektordner ablegen; old ist die PDF, die überschrieben wird. */
async function keepPdf(proj, name, old) {
  const b = $('export'), { sheet, bytes, src, fields } = cur; b.disabled = true; toast('PDF wird gesichert …', 60000);
  try {
    let r; try { r = await exportPdf(bytes, src, fields, sheet.f, sheet.i); } catch (e) { console.warn(e); return toast('Die PDF konnte nicht erstellt werden.'); }
    const id = old?.id || newId(), asset = await store.upload(r.bytes);
    const file = { name, sheet: sheet.id, kind: kindOf(sheet), day: sheet.day, project: proj, asset, made: Date.now() };
    try { await store.put('files', id, file); } catch (e) { store.delBlob(asset).catch(() => {}); throw e; }
    files = [...files.filter(f => f.id !== id), { ...file, id }];
    if (old) store.delBlob(old.asset).catch(e => console.warn(e));
    $('toast').hidden = true;
    const note = r.lost.size ? 'Diese Zeichen kennt die Schrift nicht: ' + [...r.lost].join(' ') : r.image ? 'Das Original ist geschützt, deshalb sind die Seiten als Bild gespeichert.' : '';
    dialog('PDF gesichert', el('p', { textContent: `Sie liegt im Ordner „${folderName(folderOf(proj, file.kind))}“ unter Projekte.` + (old ? ' Die frühere PDF wurde überschrieben.' : '') }), el('p', { textContent: note, hidden: !note }),
      row(btn('Zum Ordner', () => { $('dlg').close(); go('projekte', folderOf(proj, file.kind), file.kind); }), iconBtn('down', () => loadDown(file.name, r.bytes)), iconBtn('mail', () => mailDialog(file.name, r.bytes)), closeBtn('Fertig')));
  } catch (e) { console.warn(e); toast(e?.code === 'quota_or_state' || e?.code === 'quota_exceeded' ? 'Der Speicher ist voll. Bitte alte PDFs im Projektordner löschen.' : 'Sichern hat nicht geklappt. Bitte noch einmal versuchen.'); }
  finally { b.disabled = false; }
}
const iconBtn = (k, on, name = '') => { const b = btn('', on, { className: 'icon', ariaLabel: (k === 'down' ? 'PDF herunterladen' : 'PDF per E-Mail senden') + (name && ': ' + name) }); b.title = k === 'down' ? 'PDF herunterladen' : 'PDF per E-Mail senden'; b.append(icon(k)); return b; };
async function loadDown(name, bytes) {
  try { await store.save(name.replace(/[\\/:*?"<>|]/g, '-') + '.pdf', bytes); }
  catch (e) { console.warn(e); if (e?.code !== 'declined') toast(e?.code === 'rate_limited' ? 'Es ist schon eine Speicherabfrage offen.' : 'Laden geht in dieser Ansicht nicht. Öffne die App im Browser.'); }
}

/* ---------- Start ---------- */
async function start(kept) {
  if (kept?.tab) { tab = kept.tab; folder = kept.folder; document.body.classList.remove('menu'); }
  drawWork();
  window.claude?.hot?.snapshot(() => ({ tab, folder, open: cur?.sheet.id, work: dirty ? cur.sheet : null }));
  const slow = setTimeout(() => $('where').textContent = 'Die Daten sind noch nicht erreichbar. Bitte Verbindung prüfen.', 10000);
  const fail = e => { console.warn(e); clearTimeout(slow); $('where').textContent = 'Die gespeicherten Daten sind nicht erreichbar. Bitte neu öffnen.'; };
  try { store = await openStore(); } catch (e) { return fail(e); }
  const loaded = new Set();
  const take = {
    templates: l => templates = l, projects: l => projects = l, hours: l => hours = l, people: l => people = l, files: l => files = l, sheets: l => sheets = l,
    settings: l => { settings = l; const s = l.find(x => x.id === 'signature'); if (s) signature = { d: s.d, w: s.w, h: s.h }; const m = l.find(x => x.id === 'mail'); mailTo = m?.to ?? mailTo; mailFixed = !!m?.fixed; myName = l.find(x => x.id === 'me')?.name || myName; ownWords = l.find(x => x.id === 'words')?.list || []; setPen(l.find(x => x.id === 'pen')); if (cur) { sized(cur.fields); drawMarks(); drawTools(); } }
  };
  for (const col in take) store.watch(col, (l, cached) => {
    take[col](l); if (!cached) loaded.add(col);
    if (speller.on && ['settings', 'people', 'projects'].includes(col)) { allowWords(); if (cur) drawMarks(); }
    if (!ready && loaded.size === Object.keys(take).length) {
      ready = true; clearTimeout(slow); $('where').textContent = store.cloud ? 'Gespeichert in deinem Claude-Konto' : 'Gespeichert nur auf diesem Gerät';
      const w = kept?.work;
      if (kept?.open && sheets.some(s => s.id === kept.open)) openSheet(kept.open).then(() => { if (w && cur?.sheet.id === w.id) { cur.sheet = w; changed(); drawMarks(); } });
    }
    const s = col === 'sheets' && cur && l.find(x => x.id === cur.sheet.id);
    if (s && !dirty && !writing && !sel && JSON.stringify(s) !== JSON.stringify(cur.sheet)) { cur.sheet = structuredClone(s); $('title').value = s.name; drawMarks(); }
    if (!cur) drawWork();
  }, fail);
}
if (window.claude?.hot?.ready) claude.hot.ready(start); else start(window.claude?.hot?.data);
