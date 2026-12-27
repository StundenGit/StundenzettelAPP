/* Backup: alles in einer ZIP-Datei. Darin je Projekt ein Ordner mit den PDFs, dazu "Daten" zum Wiedereinspielen. */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n; });
const crc32 = b => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; };

/* ZIP ohne Komprimierung, PDFs sind schon komprimiert. entries: [Pfad, Uint8Array] */
function makeZip(entries) {
  const parts = [], dir = [], now = new Date(), time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate();
  const head = (size, fields) => { const v = new DataView(new ArrayBuffer(size)); for (const [at, n, x] of fields) n === 4 ? v.setUint32(at, x, true) : v.setUint16(at, x, true); return new Uint8Array(v.buffer); };
  let at = 0, dirSize = 0;
  for (const [path, data] of entries) {
    const name = new TextEncoder().encode(path), same = [[0, 2, 20], [2, 2, 0x800], [4, 2, 0], [6, 2, time], [8, 2, date], [10, 4, crc32(data)], [14, 4, data.length], [18, 4, data.length], [22, 2, name.length]];
    parts.push(head(30, [[0, 4, 0x04034b50], ...same.map(([o, n, x]) => [o + 4, n, x])]), name, data);
    const d = head(46, [[0, 4, 0x02014b50], [4, 2, 20], ...same.map(([o, n, x]) => [o + 6, n, x]), [42, 4, at]]); dir.push(d, name); dirSize += d.length + name.length;
    at += 30 + name.length + data.length;
  }
  return new Blob([...parts, ...dir, head(22, [[0, 4, 0x06054b50], [8, 2, entries.length], [10, 2, entries.length], [12, 4, dirSize], [16, 4, at]])], { type: 'application/zip' });
}
async function readZip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = new Map(); let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw 'Diese Datei ist kein Backup.';
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n; n--) {
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), len = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true), start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), raw = b.subarray(start, start + size);
    out.set(new TextDecoder().decode(b.subarray(at + 46, at + 46 + len)), async () => how ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : raw.slice());
    at += 46 + len + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

const safeName = t => t.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').trim() || 'Ohne Name';
let settings = [];
/* Wurde der Zettel nach dem Sichern geändert, kommt sein neuer Stand nach draußen. */
const fileBytes = f => { const s = newerSheet(f); return s ? sheetPdf(s) : store.read(f.asset); };
async function sheetPdf(s) {
  const bytes = await store.read(s.asset), src = await readPdf(bytes), fields = [];
  try {
    for (let n = 0; n < src.numPages; n++) { const page = await src.getPage(n + 1); fields.push(...await pageFields(page, page.getViewport({ scale: 1 }), n, s.layout)); }
    return (await exportPdf(bytes, src, fields, s.f, s.i)).bytes;
  } finally { src.destroy(); }
}
async function makeBackup() {
  const entries = [], used = new Set(), blobs = {}, missing = [];
  const add = (folder, name, bytes) => {
    const base = [...folder, name].map(safeName).join('/'); let path = base + '.pdf', n = 2; while (used.has(path.toLowerCase())) path = `${base} (${n++}).pdf`;
    used.add(path.toLowerCase()); entries.push([path, bytes]); return path;
  };
  /* Projekte/<Projekt>/<Zettelart>, dazu Kundendienst, Notdienst, Urlaub und was sonst kein Projekt hat je für sich. */
  const home = (x, kind) => project(x.project) ? ['Projekte', project(x.project).name, TABS[kind]] : [TABS[kind]];
  const open = sheets.filter(s => !files.some(f => f.sheet === s.id)), all = files.length + open.length; let done = 0; const step = () => toast(`Backup wird erstellt … ${++done} von ${all}`, 600000);
  for (const f of files) { step(); try { blobs[f.asset] = add(home(f, kindOfPdf(f)), f.name, await fileBytes(f)); } catch (e) { console.warn(e); missing.push(f.name); } }
  for (const s of open) { step(); try { add(home(s, kindOf(s)), s.name, await sheetPdf(s)); } catch (e) { console.warn(e); missing.push(s.name); } }
  for (const asset of new Set([...templates, ...sheets].map(x => x.asset))) {
    try { const bytes = await store.read(asset), path = `Daten/Vorlagen/${safeName(asset)}.pdf`; entries.push([path, bytes]); blobs[asset] = path; } catch (e) { console.warn(e); missing.push('Vorlage'); }
  }
  const data = { app: 'stundenzettel', version: 1, made: Date.now(), blobs, data: { projects, people, hours, templates, sheets, files, settings } };
  entries.push(['Daten/backup.json', new TextEncoder().encode(JSON.stringify(data))]);
  return { zip: makeZip(entries), missing, count: all - missing.length };
}
async function backupNow(b) {
  b.disabled = true;
  try {
    const { zip, missing, count } = await makeBackup(), name = `Stundenzettel-Backup ${isoDay(new Date())}.zip`; $('toast').hidden = true;
    const save = btn('ZIP speichern', async () => {
      try { await store.save(name, zip); } catch (e) { console.warn(e); if (e?.code !== 'declined') toast('Speichern geht in dieser Ansicht nicht. Öffne die App im Browser.'); return; }
      $('dlg').close(); toast('Das Backup wurde übergeben. Schau kurz nach, ob es im Ordner liegt.');
      store.put('settings', 'backup', { at: Date.now() }).then(drawWork).catch(e => console.warn(e));
    }, { className: 'main' });
    dialog('Backup ist fertig', el('p', { textContent: `${count === 1 ? '1 PDF' : count + ' PDFs'} in Ordnern sortiert, zusammen ${(zip.size / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB.` }),
      missing.length ? el('p', { textContent: 'Nicht enthalten, weil sie nicht geladen werden konnten: ' + missing.join(', ') }) : '', el('p', { textContent: 'Auf dem iPhone wählst du danach „In Dateien sichern“. Tippe die ZIP dort einmal an, dann wird daraus ein normaler Ordner.' }), row(closeBtn(), save));
  } catch (e) { console.warn(e); toast('Das Backup konnte nicht erstellt werden. Bitte noch einmal versuchen.'); }
  finally { b.disabled = false; }
}

/* Einen Ordner nach draußen speichern: als Ordner (ZIP) oder seine PDFs einzeln nacheinander. */
const unsaved = l => l.filter(s => !files.some(f => f.sheet === s.id));      // Zettel ohne gesicherte PDF
function folderDocs(id) {
  const used = new Set(), name = t => { const base = safeName(t); let x = base, n = 2; while (used.has(x.toLowerCase())) x = `${base} (${n++})`; used.add(x.toLowerCase()); return x + '.pdf'; };
  return [...content(files, id).map(f => ({ name: name(f.name), kind: kindOfPdf(f), get: () => fileBytes(f) })), ...unsaved(content(sheets, id)).map(s => ({ name: name(s.name), kind: kindOf(s), get: () => sheetPdf(s) }))];
}
const saveFailed = e => { console.warn(e); $('toast').hidden = true; if (e?.code !== 'declined') toast('Speichern geht in dieser Ansicht nicht. Öffne die App im Browser.'); };
function saveFolder(id) {
  const docs = folderDocs(id), title = folderName(id), buttons = [];
  /* Haken je PDF, am Anfang alle an. Einzeln gespeicherte verlieren den Haken, damit man nach einem Abbruch weitermachen kann. */
  const boxes = docs.map(() => el('input', { type: 'checkbox', checked: true, onchange: () => busy(false) })), all = el('input', { type: 'checkbox', onchange: () => { boxes.forEach(x => x.checked = all.checked); busy(false); } }), info = el('span');
  const busy = on => {
    const n = boxes.filter(x => x.checked).length; all.checked = n === docs.length; all.indeterminate = n > 0 && n < docs.length; info.textContent = `Alle (${n} von ${docs.length} ausgewählt)`;
    buttons.forEach(b => b.disabled = on || !n); [...boxes, all].forEach(x => x.disabled = on);
  };
  const chosen = () => docs.map((d, i) => ({ ...d, box: boxes[i] })).filter(d => d.box.checked);
  const load = async (d, n, of) => { toast(`PDF ${n} von ${of} …`, 600000); try { return await d.get(); } catch (e) { console.warn(e); return null; } };
  const lost = l => l.length && toast('Nicht dabei, weil sie nicht geladen werden konnten: ' + l.join(', '), 9000);
  buttons.push(btn('Als Ordner', async () => {
    busy(true); const docs = chosen(), entries = [], missing = [];
    try {
      for (const [i, d] of docs.entries()) { const x = await load(d, i + 1, docs.length); x ? entries.push([[title, ...(project(id) ? [TABS[d.kind]] : []), d.name].map(safeName).join('/'), x]) : missing.push(d.name); }
      $('toast').hidden = true; if (!entries.length) return toast('Die PDFs konnten nicht geladen werden.');
      await store.save(`${safeName(title)}.zip`, makeZip(entries)); lost(missing);
    } catch (e) { saveFailed(e); } finally { busy(false); }
  }, { className: 'main' }), btn('PDFs einzeln', async () => {
    busy(true); const docs = chosen(), missing = []; let n = 0;
    try {
      for (const [i, d] of docs.entries()) { const x = await load(d, i + 1, docs.length); $('toast').hidden = true; if (!x) { missing.push(d.name); continue; } await store.save(d.name, x); d.box.checked = false; n++; }
      toast(`${n} von ${docs.length} PDFs übergeben.`); lost(missing);
    } catch (e) { saveFailed(e); if (e?.code === 'declined') toast(`Angehalten. ${n} von ${docs.length} PDFs übergeben.`); } finally { busy(false); }
  }));
  busy(false);
  dialog(`„${title}“ speichern`, el('label', { className: 'tick' }, all, info), el('div', { className: 'names' }, ...docs.map((d, i) => el('div', {}, el('label', {}, boxes[i], d.name)))),
    el('p', { textContent: 'Als Ordner: Du speicherst einmal und bekommst eine ZIP. Einmal antippen, dann ist es ein Ordner mit den einzelnen PDFs.' }),
    el('p', { textContent: 'PDFs einzeln: ohne ZIP. Du bestätigst jede PDF und wählst, wohin sie kommt.' }), row(closeBtn('Schließen'), ...buttons.reverse()));
}
function pickFolder() {
  const list = [...[...projects].sort((a, b) => a.name.localeCompare(b.name, 'de')).map(p => p.id), ...OWN, NONE].map(id => [id, content(files, id).length + unsaved(content(sheets, id)).length]).filter(([, n]) => n);
  if (!list.length) return toast('Es gibt noch keine Zettel.');
  dialog('Welchen Ordner speichern?', ...list.map(([id, n]) => el('div', { className: 'card' }, el('button', { className: 'open', onclick: () => saveFolder(id) }, folderName(id), el('small', { textContent: n === 1 ? '1 PDF' : n + ' PDFs' })))), row(closeBtn()));
}

/* Einspielen ergänzt nur, was fehlt. Vorhandenes wird nie überschrieben. */
async function restore(bytes) {
  const zip = await readZip(bytes); if (!zip.has('Daten/backup.json')) throw 'Diese Datei ist kein Backup dieser App.';
  let b; try { b = JSON.parse(new TextDecoder().decode(await zip.get('Daten/backup.json')())); } catch { throw 'Das Backup ist beschädigt.'; }
  if (b?.app !== 'stundenzettel' || b.version !== 1 || !b.data) throw 'Diese Datei ist kein Backup dieser App.';
  const have = { projects, people, hours, templates, sheets, files, settings }, here = new Set([...templates, ...sheets, ...files].map(x => x.asset)), moved = {}; let count = 0, lost = 0;
  const asset = async id => {
    if (here.has(id)) return id;
    if (!moved[id]) { const get = zip.get(b.blobs?.[id]); if (!get) return null; moved[id] = await store.upload(await get()); }
    return moved[id];
  };
  for (const col of Object.keys(have)) {
    const known = new Set(have[col].map(x => x.id));
    for (const { id, ...d } of Array.isArray(b.data[col]) ? b.data[col] : []) {
      if (!id || known.has(id) || col === 'people' && people.some(p => sameName(p.name, d.name || ''))) continue;
      if (d.asset) { d.asset = await asset(d.asset); if (!d.asset) { lost++; continue; } }
      toast(`Backup wird eingespielt … ${++count}`, 600000); await store.put(col, id, d);
    }
  }
  return { count, lost };
}
function restoreDialog() {
  const pick = el('input', { type: 'file', accept: '.zip,application/zip', id: 'b-file' });
  const run = btn('Einspielen', async () => {
    const f = pick.files[0]; if (!f) return toast('Bitte die ZIP-Datei wählen.'); run.disabled = true;
    try { const { count, lost } = await restore(new Uint8Array(await f.arrayBuffer())); $('dlg').close(); drawWork(); toast((count ? `Fertig. ${count} Einträge ergänzt.` : 'Es fehlte nichts, alles war schon da.') + (lost ? ` ${lost} konnten nicht übernommen werden.` : ''), 9000); }
    catch (e) { run.disabled = false; typeof e === 'string' ? toast(e) : (console.warn(e), toast('Das Backup konnte nicht ganz eingespielt werden. Versuche es noch einmal, Vorhandenes bleibt erhalten.', 9000)); }
  }, { className: 'main' });
  dialog('Backup einspielen', el('p', { textContent: 'Es wird nur ergänzt, was in der App fehlt. Vorhandene Einträge bleiben, wie sie sind.' }), el('label', {}, 'ZIP-Datei', pick), row(closeBtn(), run));
}
/* Einmal im Monat ans Sichern erinnern. „Später“ gibt eine Woche Ruhe. */
function backupHint() {
  const when = id => settings.find(x => x.id === id)?.at || 0, first = Math.min(...[...hours, ...sheets].map(x => x.made || Date.now())), day = 864e5;
  const last = when('backup'), now = Date.now();
  if (now - (last || first) < 30 * day || now - when('backup-later') < 7 * day || !(hours.length || sheets.length)) return [];
  const go = btn('Jetzt sichern', () => backupNow(go), { className: 'main' });
  return [el('div', { className: 'remind' }, el('p', { textContent: last ? `Zuletzt gesichert am ${deDay(new Date(last))}. Bitte sichere deine Daten wieder.` : 'Deine Daten sind noch nie gesichert worden.' }),
    row(btn('Später', () => store.put('settings', 'backup-later', { at: Date.now() }).then(drawWork).catch(nope)), go))];
}
function backupView() {
  const at = settings.find(x => x.id === 'backup')?.at, zip = btn('Alles sichern', () => backupNow(zip));
  return [el('h3', { textContent: 'Backup' }), el('p', { className: 'hint', textContent: 'Ordner speichern: ein Projekt, Notdienst, Urlaub oder Kundendienst mit seinen PDFs. Alles sichern: alle Ordner in einer ZIP, mit Stunden und Namen, zum Wiedereinspielen. ' + (at ? 'Zuletzt alles gesichert: ' + deDay(new Date(at)) + '.' : '') }),
    el('div', { className: 'week' }, btn('Ordner speichern', pickFolder, { className: 'main' }), zip, btn('Backup einspielen', restoreDialog))];
}
