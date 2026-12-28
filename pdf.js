/* Alles rund um die PDF: lesen, Felder finden, ausgefüllte PDF schreiben.
   Positionen liegen in Seitenpunkten ab oben links, wie die Seite angezeigt wird. */
pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
const CHECK = 'M0 5L4 9L11 0';
const readPdf = bytes => pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;

const ruler = document.createElement('canvas').getContext('2d');
function fieldLines(f, text, size = fitSize(f, text)) {
  const all = String(text || '').split('\n'); if (!f.multi) return all;
  ruler.font = size + 'px Helvetica,Arial,sans-serif'; const wide = t => ruler.measureText(t).width > f.w - 4;
  return all.flatMap(line => {
    const out = [''];
    for (let w of line.split(' ')) {
      const t = out.at(-1) ? out.at(-1) + ' ' + w : w; if (!wide(t)) { out[out.length - 1] = t; continue; }
      if (out.at(-1)) out.push('');
      /* Ein Wort, das allein zu lang ist, wird mitten durchgebrochen. */
      while (wide(w)) { let n = w.length - 1; while (n > 1 && wide(w.slice(0, n))) n--; out[out.length - 1] = w.slice(0, n); out.push(''); w = w.slice(n); }
      out[out.length - 1] = w;
    }
    return out;
  });
}

const LOW = ['Anschrift', 'undefined', 'Text4', 'Kilometer einfache Fahrt'];
async function pageFields(page, vp, nr, layout) {
  if (layout === 'aufmass') return nr ? [] : aufmassFields();
  const out = [];
  for (const a of await page.getAnnotations()) {
    if (a.subtype !== 'Widget' || a.readOnly || a.hidden || !a.fieldName || a.pushButton) continue;
    const kind = a.checkBox ? 'check' : a.radioButton ? 'radio' : a.fieldType === 'Sig' ? 'sign' : a.fieldType === 'Ch' ? 'choice' : a.fieldType === 'Tx' ? 'text' : null;
    if (!kind) continue;
    const [x1, y1, x2, y2] = vp.convertToViewportRectangle(a.rect);
    const h = Math.abs(y2 - y1);
    let start = a.fieldValue ?? '';
    if (Array.isArray(start)) start = start[0] ?? '';
    if (kind === 'check') start = start && start !== 'Off' ? true : false;
    out.push({
      page: nr, name: a.fieldName, label: a.alternativeText || a.fieldName, kind, start,
      value: a.buttonValue, options: a.options || [], max: a.maxLen || 0, multi: !!a.multiLine, align: a.textAlignment || 0,
      auto: !a.defaultAppearanceData?.fontSize, calc: !!a.actions?.Calculate, x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h,
      size: a.defaultAppearanceData?.fontSize || Math.min(11, a.multiLine ? 11 : h * .7)
    });
  }
  out.sort((a, b) => Math.abs(a.y - b.y) > 5 ? a.y - b.y : a.x - b.x);
  /* Kopfzeilen des Scheins (Kunde, Anschrift, Zusatz, Kilometer) sitzen unten auf der Linie, etwas größer. */
  if (layout) for (const f of out) if (f.kind === 'text' && LOW.includes(f.name)) { f.low = true; f.multi = false; f.size = 11; }
  if (out.some(f => f.name === 'Baustelle FunktionRow1')) for (const f of out) f.label = scheinLabel(f.name);
  out.filter(f => f.kind === 'sign').forEach((f, n) => { f.other = n > 0; });   // erste Unterschrift: eigene, weitere: Kunde
  return sized(out);
}

/* Schrift auf den Zetteln, wählbar in den Einstellungen. Unterschriften und Haken bleiben blau. */
const PENS = { blau: ['Blau', '#0b1470'], schwarz: ['Schwarz', '#000000'], rot: ['Rot', '#b00000'], gruen: ['Grün', '#0b5d2a'] };
/* Größe als Zahl in Punkt; „Standard“ lässt jedem Feld seine eigene Größe. */
const SIZES = { normal: ['Standard'], ...Object.fromEntries([7, 8, 9, 10, 11, 12, 13, 14].map(n => ['p' + n, [String(n), n]])) };
let pen = { color: 'blau', size: 'normal' };
const penPt = () => SIZES[pen.size]?.[1];
const penHex = () => (PENS[pen.color] || PENS.blau)[1];
const penRgb = () => [1, 3, 5].map(i => parseInt(penHex().slice(i, i + 2), 16) / 255);
function setPen(p) { pen = { color: p?.color || 'blau', size: p?.size || 'normal' }; document.documentElement.style.setProperty('--pen', penHex()); }
const sized = fields => { for (const f of fields) if (f.kind === 'text' || f.kind === 'choice') { f.base ??= f.size; f.size = penPt() || f.base; } return fields; };

/* Die Standardschrift kennt nur westeuropäische Zeichen; andere werden zu "?". */
function cleaner(font, lost) {
  return t => [...String(t)].map(c => {
    if (c === '\n') return c;
    try { font.encodeText(c); return c; } catch { lost.add(c); return '?'; }
  }).join('');
}

/* Der Stunden-/Materialschein nennt seine Felder intern anders, als sie beschriftet sind. */
const SCHEIN = { Anschrift: 'Kunde', undefined: 'Anschrift', Text5: 'Auftrags-/Projekt-Nr.', 'Kilometer einfache Fahrt': 'Kilometer', Text3: 'Stundenzettel-Nr.', Text4: 'Zusatz',
  'Kontrollkästchen6': 'Arbeit fertig', Signatur1: 'Unterschrift Mitarbeiter', Signatur2: 'Unterschrift Auftraggeber' };
const scheinLabel = n => SCHEIN[n] || n.replace(/^Text\d+$/, 'Einheit').replace('Einheit Bezeichnung des Arbeitsvorganges bzw Material', 'Bezeichnung ').replace('Baustelle Funktion', 'Baustelle ').replace(/\s*Row(\d+)$/, ' $1');

/* Das Aufmaßblatt hat keine Formularfelder. Hier stehen sie, abgemessen am Blatt im Querformat.
   Schräge und senkrechte Felder drehen sich um (ox, oy); x und y zählen dann ab dort. */
const COLS = [130.6, 171.4, 211.9, 252.4, 292.9, 333.6, 374.1, 414.6, 455.1, 495.8, 536.4, 576.9, 617.4, 658, 698.6, 739.1, 779.6];
const ROWS = 22, colNr = c => String(c + 1).padStart(3, '0');
function aufmassFields() {
  const out = [], add = (name, x, y, w, h, more) => out.push({ page: 0, name, label: name, kind: 'text', start: '', options: [], max: 0, multi: false, align: 0, size: 9, own: true, x, y, w, h, ...more });
  const each = fn => COLS.slice(0, -1).forEach((x, c) => fn(x + 1, COLS[c + 1] - x - 2, colNr(c)));
  add('Bauvorhaben', 94, 44, 724, 13, { size: 11 }); add('Seite', 54, 68, 48, 13, { size: 10 });
  COLS.slice(0, -1).forEach((ox, c) => add('Bezeichnung ' + colNr(c), 18, 3, 69, 31, { ox, oy: 136.9, r: 62.9, multi: true, size: 8 }));
  each((x, w, n) => add('Pos.-Nr. ' + n, x, 154, w, 14.5, { align: 1 }));
  each((x, w, n) => add('Pos.-Nr. ' + n + ' unten', x, 169.8, w, 14.5, { align: 1 }));
  const h = (541.9 - 185.5) / ROWS;
  for (let r = 0; r < ROWS; r++) {
    const y = 185.5 + h * r + 1; add('Raum/Stromkreis ' + (r + 1), 16, y, 113, h - 2);
    each((x, w, n) => add(`Spalte ${n}, Zeile ${r + 1}`, x, y, w, h - 2, { align: 1 }));
  }
  each((x, w, n) => add('Summe ' + n, x, 543.4, w, 14, { align: 1 }));
  add('Datum', 0, -12, 53, 12, { ox: 797, oy: 500, r: 90 });
  add('Unterschrift Auftragnehmer', 0, -20, 81, 22, { ox: 804, oy: 323, r: 90, kind: 'sign' });
  add('Unterschrift Auftraggeber', 0, -20, 87, 22, { ox: 804, oy: 429, r: 90, kind: 'sign', other: true });
  return sized(out);
}
/* Spaltensumme; "3x2,5" zählt als Produkt. Ohne Zahlen bleibt die Summe leer. */
function columnSum(name, f) {
  const n = /^Spalte (\d+), /.exec(name)?.[1]; if (!n) return;
  let sum = 0, any = false;
  for (let r = 1; r <= ROWS; r++) {
    const parts = String(f[`Spalte ${n}, Zeile ${r}`] || '').trim().split(/\s*[x×*]\s*/i).map(t => /^-?[\d.]*,?\d+$/.test(t) ? +(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t) : NaN);
    const v = parts.reduce((a, b) => a * b, 1); if (!isNaN(v)) { sum += v; any = true; }
  }
  f['Summe ' + n] = any ? sum.toLocaleString('de-DE', { maximumFractionDigits: 2, useGrouping: false }) : '';
}

/* Punkt im Feld (auch gedreht) als Punkt auf der Seite. */
function onPage(f, x, y) {
  if (!f.r) return [x, y];
  const a = f.r * Math.PI / 180; return [f.ox + x * Math.cos(a) + y * Math.sin(a), f.oy - x * Math.sin(a) + y * Math.cos(a)];
}
/* Passt ein Eintrag nicht, wird in mehrzeiligen Feldern umgebrochen und die Schrift etwas kleiner gesetzt. */
function fitsAt(f, text, size) {
  const lines = fieldLines(f, text, size), rows = f.multi ? Math.max(1, Math.floor((f.h - size * .2) / (size * 1.15))) : lines.length;
  ruler.font = size + 'px Helvetica,Arial,sans-serif'; return lines.length <= rows && lines.every(t => ruler.measureText(t).width <= f.w - 4);
}
function fitSize(f, text) {
  let size = f.size; while (size > 4.5 && !fitsAt(f, text, size)) size = Math.max(4.5, size - .25);
  return size;
}
/* Beim Tippen wird die Schrift nie kleiner. Kleiner gesetzt wird nur, was die App oder eine Auswahlliste einträgt. */
const full = (f, text) => !fitsAt(f, text, f.size);
function fieldText(f, v) {
  const s = fitSize(f, v);
  return fieldLines(f, v, s).map((t, n) => {
    ruler.font = s + 'px Helvetica,Arial,sans-serif'; const w = ruler.measureText(t).width;
    return { t, s, x: f.align === 1 ? f.x + (f.w - w) / 2 : f.align === 2 ? f.x + f.w - w - 2 : f.x + 2, y: (f.multi ? f.y + s : f.low ? f.y + f.h - 3 : f.y + f.h / 2 + s * .35) + n * s * 1.15 };
  });
}
function fieldItems(f, v) {
  if (f.kind === 'text' || f.kind === 'choice') return fieldText(f, v).filter(l => l.t).map(l => { const [x, y] = onPage(f, l.x, l.y); return { p: f.page, k: 'text', t: l.t, s: l.s, x, y, r: f.r }; });
  return (f.kind === 'check' ? v : f.kind === 'radio' && v === f.value) ? [{ p: f.page, k: 'check', s: Math.min(f.w, f.h) * .7, x: f.x + f.w * .15, y: f.y + f.h * .15 }] : [];
}

/* spot: Punkt der angezeigten Seite in PDF-Koordinaten; turn: Drehung der Seite. */
function drawItems(page, items, font, clean, spot, turn) {
  const { rgb, degrees } = PDFLib, color = rgb(.043, .078, .44), write = rgb(...penRgb());
  for (const it of items) {
    const [x, y] = spot(it.x, it.y), rotate = degrees(turn + (it.r || 0));
    if (it.k === 'text') page.drawText(clean(it.t), { x, y, size: it.s, font, color: write, rotate });
    else page.drawSvgPath(it.k === 'check' ? CHECK : it.d, { x, y, scale: it.s / (it.k === 'check' ? 11 : 100), borderColor: color, borderWidth: it.k === 'check' ? 1.8 : 2.4, borderLineCap: 1, rotate });
  }
}

/* Farbe für ein Formularfeld: pdf-lib liest sie aus dessen Vorgabe ("DA"). */
function paint(field) {
  const op = ' ' + penRgb().map(n => +n.toFixed(3)).join(' ') + ' rg';
  for (const x of [field.acroField, ...field.acroField.getWidgets()]) { const da = x.getDefaultAppearance(); if (da || x === field.acroField) x.setDefaultAppearance((da || '/Helv 0 Tf') + op); }
}
async function fillPdf(bytes, src, fields, values, items, flatten) {
  const out = await PDFLib.PDFDocument.load(bytes), lost = new Set();
  const font = await out.embedFont(PDFLib.StandardFonts.Helvetica), clean = cleaner(font, lost), extra = [];
  for (const f of fields) if (f.own) extra.push(...fieldItems(f, values[f.name]));
  if (fields.some(f => !f.own)) {
    const form = out.getForm(), seen = new Set();
    for (const f of fields) {
      if (f.own || f.kind === 'sign' || seen.has(f.name) || !(f.name in values)) continue;
      seen.add(f.name);
      const v = values[f.name];
      if (f.low || f.multi && f.kind === 'text') { extra.push(...fieldItems(f, v)); continue; }      // selbst zeichnen, wie auf dem Bildschirm
      try {
        if (f.kind === 'check') v ? form.getCheckBox(f.name).check() : form.getCheckBox(f.name).uncheck();
        else if (f.kind === 'radio') {
          const g = form.getRadioGroup(f.name);
          try { g.select(v); } catch { g.select(g.getOptions()[+v]); }
        } else if (f.kind === 'choice') {
          const g = form.getFieldMaybe(f.name), o = f.options.find(o => o.exportValue === v);
          paint(g);
          if (!v) g.clear(); else try { g.select(v); } catch { g.select(o.displayValue); }
        } else {
          const t = form.getTextField(f.name); if (t.getMaxLength() < String(v ?? '').length) t.removeMaxLength(); const s = fitSize(f, v);
          if (f.auto || s < f.size || penPt()) t.setFontSize(s);
          paint(t);
          t.setText(clean(v));
        }
      } catch (e) {
        console.warn('Feld direkt gezeichnet:', f.name, e);
        extra.push(...fieldItems(f, v));
      }
    }
    form.updateFieldAppearances(font);
    if (flatten) {
      // Leere digitale Signaturfelder lassen sich nicht einbetten; unterschrieben wird gezeichnet.
      for (const f of form.getFields()) if (f instanceof PDFLib.PDFSignature) form.removeField(f);
      form.flatten();
      // pdf-lib lässt Verweise auf die entfernten Felder stehen; strenge Leser melden sie als Fehler.
      for (const p of out.getPages()) {
        const list = p.node.Annots();
        for (let n = (list?.size() || 0) - 1; n >= 0; n--) if (!out.context.lookup(list.get(n))) list.remove(n);
      }
    }
  }
  for (let n = 0; n < src.numPages; n++) {
    const vp = (await src.getPage(n + 1)).getViewport({ scale: 1 });
    drawItems(out.getPage(n), [...extra, ...items].filter(i => i.p === n), font, clean, (x, y) => vp.convertToPdfPoint(x, y), vp.rotation);
  }
  return { bytes: await out.save(), lost };
}

/* Geschützte oder beschädigte PDFs: Seiten als Bild übernehmen und darauf schreiben. */
async function fillAsImage(src, fields, values, items) {
  const out = await PDFLib.PDFDocument.create(), lost = new Set();
  const font = await out.embedFont(PDFLib.StandardFonts.Helvetica), clean = cleaner(font, lost);
  for (let i = 0; i < src.numPages; i++) {
    const page = await src.getPage(i + 1), one = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 2.5 });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp, annotationMode: 2 }).promise;
    const img = await out.embedJpg(c.toDataURL('image/jpeg', .9)), p = out.addPage([one.width, one.height]);
    p.drawImage(img, { x: 0, y: 0, width: one.width, height: one.height });
    const all = [...fields.filter(f => f.page === i).flatMap(f => fieldItems(f, f.name in values ? values[f.name] : f.start)), ...items.filter(t => t.p === i)];
    drawItems(p, all, font, clean, (x, y) => [x, one.height - y], 0);
  }
  return { bytes: await out.save(), lost, image: true };
}

async function exportPdf(...a) {
  for (const flatten of [true, false])
    try { return await fillPdf(...a, flatten); } catch (e) { console.warn('Export, nächster Weg:', e); }
  return fillAsImage(...a.slice(1));
}

/* Eingebaute Vorlagen, falls noch keine eigene PDF da ist. */
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const FORMS = {
  woche: { title: 'Wochenzettel', head: ['Name', 'Firma', 'Woche vom', 'bis'], rows: DAYS, first: ['Tag', 65], h: 38, sum: 'Stunden',
    cols: [['Datum', 50], ['Beginn', 45], ['Ende', 45], ['Pause', 45], ['Stunden', 50], ['Baustellen', 195]], signs: ['Datum, Unterschrift Mitarbeiter', 'Datum, Unterschrift Vorgesetzter'] },
  bau: { title: 'Baustellenzettel', head: ['Baustelle', 'Datum', 'Auftraggeber', 'Mitarbeiter'], rows: 11, h: 30, sum: 'Stunden',
    cols: [['Ausgeführte Arbeiten', 265], ['Material', 175], ['Stunden', 55]], signs: ['Datum, Unterschrift Mitarbeiter', 'Datum, Unterschrift Auftraggeber'] },
  extra: { title: 'Extrastundenzettel', head: ['Baustelle', 'Datum', 'Auftraggeber', 'Grund'], rows: 10, h: 30, sum: 'Stunden',
    cols: [['Mitarbeiter', 115], ['Beginn', 45], ['Ende', 45], ['Pause', 45], ['Stunden', 55], ['Ausgeführte Arbeiten', 190]], signs: ['Datum, Unterschrift Mitarbeiter', 'Datum, Unterschrift Auftraggeber'] },
  mass: { title: 'Aufmaß', head: ['Baustelle', 'Datum', 'Auftraggeber', 'Erstellt von'], rows: 16, h: 25,
    cols: [['Pos', 35], ['Bezeichnung', 180], ['Länge', 50], ['Breite', 50], ['Höhe', 50], ['Anzahl', 45], ['Ergebnis', 50], ['Einheit', 35]], signs: ['Datum, Unterschrift Ersteller', 'Datum, Unterschrift Auftraggeber'] }
};
async function simpleForm(kind) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib, F = FORMS[kind], d = await PDFDocument.create(), p = d.addPage([595, 842]);
  const font = await d.embedFont(StandardFonts.Helvetica), bold = await d.embedFont(StandardFonts.HelveticaBold), form = d.getForm();
  const line = (x1, y1, x2, y2) => p.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: .7, color: rgb(.3, .3, .35) });
  const say = (t, x, y, f = font, size = 10) => p.drawText(t, { x, y, size, font: f });
  const field = (name, x, y, width, height = 18, size = 10, multi) => {
    const t = form.createTextField(name); if (multi) t.enableMultiline(); t.addToPage(p, { x, y, width, height, borderWidth: 0, font }); t.setFontSize(size);
  };
  say(F.title, 50, 775, bold, 22);
  F.head.forEach((n, i) => { const x = i % 2 ? 310 : 50, y = 735 - 30 * (i >> 1); say(n, x, y); field(n, x + 68, y - 5, 167); line(x + 68, y - 6, x + 235, y - 6); });
  const cols = F.first ? [F.first, ...F.cols] : F.cols, names = Array.isArray(F.rows) ? F.rows : Array.from({ length: F.rows }, (_, i) => 'Zeile ' + (i + 1));
  const top = 670, h = F.h, bottom = top - 26 - h * names.length; let x = 50; const at = {};
  for (const [n, w] of cols) { at[n] = [x, w]; say(n, x + 4, top - 17, bold, 9); line(x, top, x, bottom); x += w; }
  line(x, top, x, bottom); line(50, top, x, top);
  for (let r = 0; r <= names.length; r++) line(50, top - 26 - h * r, x, top - 26 - h * r);
  names.forEach((row, r) => {
    const y = top - 26 - h * (r + 1); if (F.first) say(row, 54, y + h / 2 - 3, font, 9);
    for (const [n, w] of F.cols) field(row + ' ' + n, at[n][0] + 2, y + 3, w - 4, h - 6, 9, w > 100);
  });
  if (F.sum) { const [sx, w] = at[F.sum]; say('Summe', sx - 40, bottom - 18, bold); field('Summe Stunden', sx + 2, bottom - 23, w - 4, 18); line(sx, bottom - 25, sx + w, bottom - 25); }
  F.signs.forEach((n, i) => { const sx = i ? 310 : 50; line(sx, 110, sx + 235, 110); say(n, sx, 97, font, 9); });
  return d.save();
}
