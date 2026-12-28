/* Die Bereiche links und ihr Arbeitsbereich rechts: Stunden, Zettel, Projekte. */
const KINDS = { woche: 'Wochenzettel', bau: 'Baustellenzettel', extra: 'Extrastundenzettel', mass: 'Aufmaß', kunden: 'Kundendienst', notdienst: 'Notdienst', urlaub: 'Urlaubsantrag' };
/* Derselbe Schein wie der Baustellenzettel; dieses Wort steht im Feld neben dem Kunden. */
const MARK = { extra: 'Extra', notdienst: 'Notdienst' };
const isSingle = kind => kind === 'kunden' || kind === 'notdienst';      // Zettel für einen einzelnen Kunden, ohne Projekt
const noProject = kind => isSingle(kind) || kind === 'urlaub';
/* Notdienst: ankreuzbare Pauschalen mit fester Zeile in der Materialtabelle. Die Einheit von Zeile n heißt im Schein Text(n + 6). */
const FLAT = [{ row: 15, text: 'Notdienstpauschale', price: '50,00' }, { row: 16, text: 'Fahrkostenpauschale', price: '' }];
/* Uhrzeit des Einsatzes in Zeile 6, kurz geschrieben: 15-16:30 */
const shortTime = t => t.replace(/^0(?=\d)/, '').replace(/:00$/, '');
const longTimes = s => { const m = /^(\d{1,2})(?::(\d\d))?-(\d{1,2})(?::(\d\d))?$/.exec(s || ''); return m ? [m[1].padStart(2, '0') + ':' + (m[2] || '00'), m[3].padStart(2, '0') + ':' + (m[4] || '00')] : ['', '']; };
const flatFields = x => ({ ['MengeRow' + x.row]: '1', ['Text' + (x.row + 6)]: 'psch', ['Einheit Bezeichnung des Arbeitsvorganges bzw MaterialRow' + x.row]: x.text, ['EinzelpreisRow' + x.row]: x.price });
const isJob = kind => kind === 'bau' || kind === 'kunden' || kind in MARK;
const TABS = { stunden: 'Stunden', ...KINDS, urlaub: 'Urlaub', projekte: 'Projekte', mehr: 'Einstellungen' };
/* Symbole der Bereiche links, 24 x 24. */
const TAB_ICONS = {
  stunden: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  woche: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
  bau: '<path d="M3.5 17.5h17M5.5 17.5V15a6.5 6.5 0 0 1 13 0v2.5M10 9V6.5h4V9"/>',
  extra: '<circle cx="11" cy="13" r="7.5"/><path d="M11 9v4l2.5 1.5M19 3v5M16.5 5.5h5"/>',
  mass: '<path d="M3 15.5 15.5 3 21 8.5 8.5 21zM7 11.5l2 2M10 8.5l3 3M13 5.5l2 2"/>',
  kunden: '<path d="M14.5 6.5a4 4 0 0 1 5-3l-2.5 2.7 1.8 1.8L21.5 5.5a4.5 4.5 0 0 1-6 5.5L8 19a2.2 2.2 0 0 1-3-3l8-7.5a4 4 0 0 1 1.5-2z"/>',
  notdienst: '<path d="M13 3 5 13.5h6L10.5 21 19 10h-6z"/>',
  urlaub: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  projekte: '<path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  mehr: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'
};
let tab = 'stunden', folder = null, part = '', weekStart = null, fileFor = {};
const NONE = '-';                                  // Ordner für Zettel ohne Projekt

const kindOf = s => s.kind || 'woche';
const num = h => (h || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const total = l => l.reduce((n, e) => n + (e.h || 0), 0);
const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const project = id => projects.find(p => p.id === id);
const siteName = e => project(e.project)?.name || e.site || '';      // auf dem Zettel bleibt das Feld sonst leer
const place = e => siteName(e) || 'Ohne Projekt';
const byDay = (a, b) => b.day.localeCompare(a.day) || b.made - a.made;
const btn = (text, onclick, more = {}) => el('button', { type: 'button', textContent: text, onclick, ...more });
const nope = e => { console.warn(e); toast('Speichern hat nicht geklappt. Bitte noch einmal versuchen.'); };

function go(t, f = null, p = '') { tab = t; folder = f; part = p; document.body.classList.remove('menu'); if (cur || !$('editor').hidden) leaveSheet(); else drawWork(); $('list').scrollTop = 0; }

function drawWork() {
  $('tabs').replaceChildren(...Object.entries(TABS).map(([k, name]) => {
    const n = k === 'projekte' ? projects.length : k === 'stunden' || k === 'mehr' ? 0 : sheets.filter(s => kindOf(s) === k).length;
    const b = el('button', { onclick: () => go(k), ariaCurrent: String(k === tab) }, el('span', { textContent: name }), n ? el('small', { textContent: n }) : '');
    b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true">${TAB_ICONS[k]}</svg>`); return b;
  }));
  if (folder && folder[0] !== NONE && ready && !project(folder)) folder = null;
  $('up').hidden = !folder; $('head').textContent = folder ? folderName(folder) : TABS[tab];
  /* Im Projektordner oben nur „+ Neu“ und „•••“. */
  const own = !!folder && folder[0] !== NONE, add = $('add'); add.hidden = (!!folder && !own) || tab === 'mehr';
  let more = $('more'); if (!more) add.after(more = btn('•••', null, { id: 'more', ariaLabel: 'Aktionen zum Projekt' }));
  more.hidden = !own; more.onclick = () => folderMenu(folder);
  if (own) { const id = folder; add.textContent = '+ Neu'; add.onclick = () => folderNew(id); }
  else if (tab === 'stunden') { add.textContent = 'Eintragen'; add.onclick = () => hourDialog(null, isoDay(new Date())); }
  else if (tab === 'projekte') { add.textContent = 'Neues Projekt'; add.onclick = () => projectDialog(); }
  else if (tab !== 'mehr') { add.textContent = 'Neu'; add.onclick = () => newDialog(tab); }
  const box = $('list');
  if (!ready) return box.replaceChildren(el('p', { className: 'empty', textContent: 'Daten werden geladen …' }));
  box.replaceChildren(...(tab === 'stunden' ? [...backupHint(), ...hoursView()] : tab === 'projekte' ? folder ? folderView() : projectsView() : tab === 'mehr' ? settingsView() : sheetsView()));
  /* Die Reiter stehen in einer Zeile; der gewählte bleibt sichtbar. */
  box.querySelector('.parts [aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/* ---------- Stunden ---------- */
/* Übersicht über der Woche: Summe und je Tag ein Balken. Ein Tipp auf den Balken springt zum Tag. */
/* ---------- Vertragszeit und Überstunden ---------- */
const DEFAULT_WORK = [8, 8, 8, 8, 6.5];      // Montag bis Freitag
const contract = () => settings.find(x => x.id === 'work')?.days || DEFAULT_WORK;
/* Feiertage, Urlaub und Krankheit werden mit den normalen Stunden eingetragen, darum gilt an Feiertagen das normale Soll. */
function target(day) { const i = (fromIso(day).getDay() + 6) % 7; return i > 4 ? 0 : contract()[i]; }
/* Gezählt werden nur Tage mit Einträgen, sonst stünden Urlaub, Krankheit und kommende Tage als Minus da. */
const overtime = list => Math.round([...new Set(list.map(e => e.day))].reduce((n, day) => n + total(list.filter(e => e.day === day)) - target(day), 0) * 100) / 100;
const signed = x => (x > 0 ? '+' : x < 0 ? '−' : '±') + num(Math.abs(x));
const overLine = list => el('b', { className: 'extra', textContent: `Überstunden ${signed(overtime(list))}` });
let span = 'week', monthStart = null;
function spanSwitch() {
  return el('div', { className: 'parts', role: 'group', ariaLabel: 'Zeitraum' }, ...[['week', 'Woche'], ['month', 'Monat']].map(([k, t]) => btn(t, () => {
    if (k === 'month' && span !== 'month') { const d = plus(weekStart, 3); monthStart = new Date(d.getFullYear(), d.getMonth(), 1); }
    span = k; drawWork();
  }, { ariaPressed: String(span === k) })));
}
function bars(items, top) {
  const strip = el('div', { className: 'strip' }, ...items.map(x => {
    const bar = el('i'); bar.style.height = Math.round(x.h / top * 64) + 'px';
    const b = btn('', x.go, { className: x.now ? 'now' : '', ariaLabel: x.label });
    b.append(el('small', { textContent: x.h ? num(x.h) : '' }), bar, el('span', { textContent: x.name })); return b;
  }));
  strip.style.gridTemplateColumns = `repeat(${items.length}, minmax(0, 1fr))`; return strip;
}
function monthView() {
  const first = monthStart, last = new Date(first.getFullYear(), first.getMonth() + 1, 0), from = isoDay(first), to = isoDay(last), today = isoDay(new Date());
  const all = hours.filter(e => e.day >= from && e.day <= to), weeks = [];
  for (let mon = monday(first); isoDay(mon) <= to; mon = plus(mon, 7)) {
    const a = isoDay(mon), z = isoDay(plus(mon, 6)), list = all.filter(e => e.day >= a && e.day <= z), at = mon;
    weeks.push({ mon, list, h: total(list), name: 'KW ' + week(mon), now: today >= a && today <= z, label: `Kalenderwoche ${week(mon)} zeigen, ${num(total(list))} Stunden`, go: () => { weekStart = at; span = 'week'; drawWork(); } });
  }
  const step = n => { monthStart = new Date(first.getFullYear(), first.getMonth() + n, 1); drawWork(); };
  return [spanSwitch(), el('div', { className: 'week' }, btn('‹', () => step(-1), { ariaLabel: 'Voriger Monat' }), el('strong', { textContent: first.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }) }),
    btn('›', () => step(1), { ariaLabel: 'Nächster Monat' }), btn('Heute', () => { monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1); drawWork(); })),
    el('div', { className: 'over' }, el('div', { className: 'tot' }, el('strong', { textContent: num(total(all)) }), el('span', { textContent: 'Stunden in diesem Monat' }), overLine(all)), bars(weeks, Math.max(40, ...weeks.map(w => w.h)))),
    ...weeks.map(w => el('div', { className: 'card' }, el('button', { className: 'open', onclick: w.go }, w.name, el('small', { textContent: `${num(w.h)} Std. · Überstunden ${signed(overtime(w.list))}` }))))];
}
function weekChart(days, all) {
  const sums = days.map(day => total(all.filter(e => e.day === day))), top = Math.max(10, ...sums), today = isoDay(new Date());
  const soll = days.reduce((n, day) => n + target(day), 0);
  return el('div', { className: 'over' }, el('div', { className: 'tot' }, el('strong', { textContent: num(total(all)) }), el('span', { textContent: `Stunden in dieser Woche, Soll ${num(soll)}` }), overLine(all)),
    bars(sums.map((h, i) => ({ h, name: DAYS[i].slice(0, 2), now: days[i] === today, label: `Zu ${DAYS[i]} springen, ${num(h)} Stunden`, go: () => $('day-' + i).scrollIntoView({ block: 'start' }) })), top));
}
function hoursView() {
  weekStart ||= monday(new Date());
  if (span === 'month') return monthView();
  const days = DAYS.map((_, i) => isoDay(plus(weekStart, i))), all = hours.filter(e => days.includes(e.day)), out = [];
  const step = n => { weekStart = plus(weekStart, n); drawWork(); };
  out.push(spanSwitch(), el('div', { className: 'week' }, btn('‹', () => step(-7), { ariaLabel: 'Vorige Woche' }),
    el('strong', { textContent: `KW ${week(weekStart)}, ${deDay(weekStart).slice(0, 6)} bis ${deDay(plus(weekStart, 6))}` }), btn('›', () => step(7), { ariaLabel: 'Nächste Woche' }),
    btn('Heute', () => { weekStart = monday(new Date()); drawWork(); })), weekChart(days, all));
  days.forEach((day, i) => {
    const list = all.filter(e => e.day === day).sort((a, b) => (a.from || '').localeCompare(b.from || '') || a.made - b.made), head = el('div', { className: day === isoDay(new Date()) ? 'day today' : 'day', id: 'day-' + i }, el('h3', { textContent: `${DAYS[i]}, ${deDay(fromIso(day)).slice(0, 6)}` }));
    if (list.length) { const d = overtime(list), t = [list.length > 1 ? num(total(list)) + ' Std.' : '', d ? signed(d) : ''].filter(Boolean).join(' · '); if (t) head.append(el('span', { textContent: t })); }
    else {
      const last = hours.filter(e => e.day < day && e.day >= isoDay(plus(fromIso(day), -7))).sort(byDay)[0]?.day;
      if (last && i < 5) head.append(btn('Wie ' + DAYS[(fromIso(last).getDay() + 6) % 7], () => copyDay(last, day), { title: 'Einträge vom ' + deDay(fromIso(last)) + ' übernehmen' }));
    }
    head.append(btn('+', () => hourDialog(null, day), { ariaLabel: 'Stunden eintragen für ' + DAYS[i] }));
    out.push(head, ...list.map(hourCard));
  });
  out.push(el('div', { className: 'sum' }, btn('Wochenzettel schreiben', () => newDialog('woche', { day: isoDay(weekStart) }), { className: 'main' })));
  return out;
}
function hourCard(e, _, __, withDay) {
  const time = e.from && e.to ? `${e.from} bis ${e.to}${e.pause ? `, ${e.pause} Min. Pause` : ''}` : '';
  const info = [withDay === true ? deDay(fromIso(e.day)) : '', time, e.who ? 'mit ' + e.who : '', e.boss ? 'Mitfahrer bei ' + e.boss : '', e.note].filter(Boolean).join(' · ');
  return el('div', { className: 'card' }, el('button', { className: 'open', onclick: () => hourDialog(e) }, withDay === true ? '' : place(e), el('small', { textContent: info })), el('b', { textContent: num(e.h) }));
}
async function copyDay(from, to) {
  try { for (const e of hours.filter(e => e.day === from)) { const { id, ...d } = e; await store.put('hours', newId(), { ...d, day: to, made: Date.now() }); } } catch (e) { nope(e); }
}

/* Auswahl eines Projekts, mit Feld für ein neues. */
function projectPick(value) {
  const s = el('select', { id: 'p-pick' }, el('option', { value: '', textContent: 'Ohne Projekt' }), ...[...projects].sort((a, b) => a.name.localeCompare(b.name, 'de')).map(p => el('option', { value: p.id, textContent: p.name })), el('option', { value: 'new', textContent: 'Neues Projekt …' }));
  s.value = project(value) ? value : ''; const n = el('input', { id: 'p-new', placeholder: 'Name der Baustelle', ariaLabel: 'Name des neuen Projekts', hidden: true });
  s.addEventListener('change', () => { n.hidden = s.value !== 'new'; if (!n.hidden) n.focus(); });
  return { box: el('label', {}, 'Projekt / Baustelle', s, n), select: s, input: n, name: () => s.value === 'new' ? n.value.trim() : project(s.value)?.name || '',
    async get() {
      if (s.value !== 'new') return s.value;
      const name = n.value.trim(); if (!name) throw 'Bitte den Namen des neuen Projekts eintragen.';
      const old = projects.find(p => p.name.toLowerCase() === name.toLowerCase()); if (old) return old.id;
      const id = newId(), p = { name, made: Date.now() }; await store.put('projects', id, p); if (!project(id)) projects.push({ ...p, id }); return id;
    } };
}

/* Dropdown mit gespeicherten Kollegen, immer nur einer. Ältere Einträge können mehrere Namen mit Komma haben. */
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const splitNames = t => (t || '').split(',').map(n => n.trim()).filter(Boolean);
async function keepName(name) {
  const old = people.find(p => sameName(p.name, name)); if (old) return old.name;
  const id = newId(); await store.put('people', id, { name }); if (!people.some(p => p.id === id)) people.push({ name, id }); return name;
}
const AWAY = ['Urlaub', 'Krank', 'Feiertag'];
/* Als Mitfahrer: Baustelle frei eintragen und den bauleitenden Monteur wählen oder neu eintragen. */
function ridePick(e) {
  /* Einmal eingetragene Baustellen und alle Projekte stehen zur Auswahl. */
  const now = e?.boss ? place(e) : '', sites = [...projects.map(p => p.name), ...hours.map(h => h.site), now].filter(n => n && !AWAY.includes(n)).sort((a, b) => a.localeCompare(b, 'de')).filter((n, i, all) => !i || !sameName(n, all[i - 1]));
  const site = el('input', { id: 'h-site', value: now, placeholder: 'Name der Baustelle', ariaLabel: 'Name der Baustelle', autocomplete: 'off', hidden: sites.length > 0 });
  const pick = el('select', { id: 'h-site-pick', hidden: !sites.length }, el('option', { value: '', textContent: 'Baustelle auswählen' }), ...sites.map(n => el('option', { value: n, textContent: n })), el('option', { value: '+', textContent: 'Neue Baustelle …' }));
  pick.value = sites.find(n => sameName(n, now)) || '';
  pick.onchange = () => { site.hidden = pick.value !== '+'; site.value = pick.value === '+' ? '' : pick.value; if (!site.hidden) site.focus(); };
  const names = people.map(p => p.name); if (e?.boss && !names.includes(e.boss)) names.push(e.boss); names.sort((a, b) => a.localeCompare(b, 'de'));
  const boss = el('select', { id: 'h-boss' }, el('option', { value: '', textContent: 'Monteur auswählen' }), ...names.map(n => el('option', { value: n, textContent: n })), el('option', { value: '+', textContent: 'Neuer Name …' }));
  const fresh = el('input', { id: 'h-boss-new', placeholder: 'Name des Monteurs', ariaLabel: 'Name des Monteurs', autocomplete: 'off', hidden: true }); boss.value = e?.boss || '';
  boss.onchange = () => { fresh.hidden = boss.value !== '+'; if (!fresh.hidden) fresh.focus(); };
  return { box: el('div', {}, el('label', {}, 'Baustelle', pick, site), el('label', {}, 'Bauleitender Monteur', boss, fresh)), async get() {
    const s = site.value.trim(), n = boss.value === '+' ? fresh.value.trim().replace(/,/g, ' ') : boss.value;
    if (!s) throw 'Bitte die Baustelle eintragen.'; if (!n) throw 'Bitte den bauleitenden Monteur eintragen.';
    return { site: s, boss: boss.value === '+' ? await keepName(n) : n, project: projects.find(p => sameName(p.name, s))?.id || '' };
  } };
}

function peoplePick(value) {
  const chosen = splitNames(value), list = el('div', { className: 'names' }), fresh = el('input', { id: 'h-new', placeholder: 'Neuer Name', ariaLabel: 'Neuer Name', autocomplete: 'off' });
  const panel = el('div', { className: 'drop', hidden: true }), open = btn('', () => { panel.hidden = !panel.hidden; draw(); }, { id: 'h-who', className: 'pick' });
  const all = () => [...people.map(p => p.name), ...chosen.filter(n => !people.some(p => sameName(p.name, n)))].sort((a, b) => a.localeCompare(b, 'de'));
  const draw = () => {
    open.textContent = chosen.join(', ') || 'Kollege auswählen'; open.ariaExpanded = String(!panel.hidden); open.ariaLabel = 'Mit wem: ' + open.textContent;
    const names = all();
    list.replaceChildren(...names.map(name => {
      const saved = people.find(p => p.name === name), box = el('input', { type: 'checkbox', checked: chosen.some(n => sameName(n, name)) });
      box.onchange = () => { chosen.splice(0, chosen.length, ...(box.checked ? [name] : [])); panel.hidden = box.checked; draw(); };
      const line = el('div', {}, el('label', {}, box, name));
      if (saved) line.append(btn('Entfernen', async () => {
        try { await store.del('people', saved.id); people = people.filter(p => p.id !== saved.id); const i = chosen.findIndex(n => sameName(n, name)); if (i >= 0) chosen.splice(i, 1); draw(); } catch (x) { nope(x); }
      }, { ariaLabel: name + ' aus der Liste entfernen' }));
      return line;
    }));
  };
  const add = async () => {
    const name = fresh.value.replace(/,/g, ' ').trim(); fresh.value = ''; if (!name) return;
    chosen.splice(0, chosen.length, await keepName(name)); panel.hidden = true; draw();
  };
  const plus = btn('Hinzufügen', () => add().catch(nope));
  fresh.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add().catch(nope); } };
  panel.append(list, el('div', { className: 'fresh' }, fresh, plus)); draw();
  return { box: el('div', { className: 'who' }, el('span', { textContent: 'Mit wem' }), open, panel), async get() { const typed = fresh.value.replace(/,/g, ' ').trim(); return typed ? people.find(p => sameName(p.name, typed))?.name || typed : chosen.join(', '); /* nur Getipptes wird nicht gespeichert */ } };
}

function hourDialog(e, day) {
  if (!ready) return;
  const input = (id, type, value, more = {}) => el('input', { id, type, value: value ?? '', ...more }), lab = (t, x) => el('label', {}, t, x);
  const d = input('h-day', 'date', e?.day || day), p = projectPick(e ? e.project : [...hours].sort((a, b) => b.made - a.made)[0]?.project), ride = input('h-ride', 'checkbox', 'x', { checked: !!e?.boss }), other = ridePick(e), who = peoplePick(e?.who);
  /* Urlaub, Krank und Feiertag stehen mit in der Liste. Die Stunden trägt man selbst ein, auch halbe Tage. */
  p.select.lastElementChild.before(...AWAY.map(n => el('option', { value: '!' + n, textContent: n })));
  if (AWAY.includes(e?.site) && !e.boss) p.select.value = '!' + e.site;
  const swap = () => { p.box.hidden = who.box.hidden = ride.checked; other.box.hidden = !ride.checked; }; ride.onchange = swap; swap();
  const from = input('h-from', 'time', e?.from), to = input('h-to', 'time', e?.to), pause = el('select', { id: 'h-pause' }, ...[...new Set([...Array.from({ length: 25 }, (_, i) => i * 5), e?.pause || 0])].sort((a, b) => a - b).map(m => el('option', { value: m || '', textContent: m ? m + ' Min.' : 'keine' })));
  pause.value = e?.pause || '';
  const h = input('h-h', 'text', e ? num(e.h) : '', { inputMode: 'decimal', placeholder: 'z. B. 8,5' }), note = input('h-note', 'text', e?.note, { autocomplete: 'off' });
  const calc = () => {
    if (!from.value || !to.value) return; const m = t => t.split(':').reduce((a, b) => a * 60 + +b);
    let min = m(to.value) - m(from.value); if (min < 0) min += 1440; h.value = num(Math.max(0, min - (+pause.value || 0)) / 60);
  };
  for (const x of [from, to, pause]) x.oninput = calc;
  const save = btn(e ? 'Speichern' : 'Eintragen', async () => {
    const n = h.value.trim(), val = +(n.includes(',') ? n.replace(/\./g, '').replace(',', '.') : n); if (!d.value) return toast('Bitte einen Tag wählen.');
    const free = !n && !ride.checked && p.select.value[0] === '!';      // Urlaub, Krank, Feiertag gehen auch ohne Stunden
    if (!free && !(val > 0 && val <= 24)) return toast('Bitte Beginn und Ende oder die Stunden eintragen.');
    save.disabled = true;
    try {
      const away = !ride.checked && p.select.value[0] === '!' ? p.select.value.slice(1) : '';
      const where = ride.checked ? await other.get() : { project: away ? '' : await p.get(), site: away, boss: '' }, mates = ride.checked || away ? '' : await who.get();
      await store.put('hours', e?.id || newId(), { day: d.value, ...where, who: mates, from: from.value, to: to.value, pause: +pause.value || 0, h: Math.round(val * 100) / 100, note: note.value.trim(), made: e?.made || Date.now() });
      weekStart = monday(fromIso(d.value)); $('dlg').close(); drawWork();
    } catch (err) { save.disabled = false; typeof err === 'string' ? toast(err) : nope(err); }
  }, { className: 'main' });
  const buttons = row(closeBtn(), save);
  if (e) buttons.prepend(btn('Löschen', () => dialog('Stunden löschen?', el('p', { textContent: `${deDay(fromIso(e.day))} · ${place(e)} · ${num(e.h)} Std.` }),
    row(closeBtn(), btn('Löschen', async () => { try { await store.del('hours', e.id); $('dlg').close(); } catch (x) { nope(x); } }, { className: 'main' })))));
  dialog(e ? 'Stunden ändern' : 'Stunden eintragen', lab('Tag', d), el('label', { className: 'tick' }, ride, 'Mitfahrer'), p.box, other.box, who.box,
    el('div', { className: 'pair' }, lab('Beginn', from), lab('Ende', to), lab('Pause', pause)), lab('Stunden', h), lab('Tätigkeit (nur für dich, steht nicht auf dem Zettel)', note), buttons);
}

/* ---------- Zettel ---------- */
function sheetCard(s, sub) {
  return el('div', { className: 'card' }, el('button', { className: 'open', onclick: () => openSheet(s.id) }, s.name, el('small', { textContent: [sub, deDay(fromIso(s.day))].filter(Boolean).join(' · ') })),
    btn('•••', () => sheetMenu(s), { ariaLabel: 'Mehr zu ' + s.name }));
}
let query = '';
function sheetsView() {
  const all = sheets.filter(s => kindOf(s) === tab).sort(byDay), out = [];
  if (!all.length) return [el('div', { className: 'empty' }, el('p', { textContent: `Noch kein ${KINDS[tab]}.` + (templates.some(t => kindOf(t) === tab) ? '' : ' Lade deine leere PDF einmal hoch, danach füllst du sie hier immer wieder neu aus.') }), btn(tab === 'mass' ? 'Aufmaß schreiben' : KINDS[tab] + ' schreiben', () => newDialog(tab), { className: 'main' }))];
  const cards = el('div'), fill = () => {
    cards.replaceChildren(); let month = '';
    for (const s of all.filter(s => (s.name + ' ' + place(s)).toLowerCase().includes(query.toLowerCase()))) {
      const m = fromIso(s.day).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }); if (m !== month) cards.append(el('h3', { textContent: month = m }));
      cards.append(sheetCard(s, noProject(tab) && !project(s.project) ? '' : place(s)));
    }
    if (!month) cards.append(el('p', { className: 'empty', textContent: 'Nichts gefunden.' }));
  };
  if (all.length > 5) out.push(el('input', { id: 'search', type: 'search', value: query, placeholder: 'Name oder Baustelle suchen', ariaLabel: 'Zettel suchen', style: 'width:100%;display:block;background:var(--bar)', oninput: e => { query = e.target.value; fill(); } })); else query = '';
  fill(); return [...out, cards];
}

function sheetMenu(s) {
  const t = { name: s.tplName, asset: s.asset, kind: kindOf(s), layout: s.layout || '', simple: s.simple || false };
  dialog(s.name, el('div', { className: 'stack' }, btn('Leer neu anlegen', () => createDialog(t, { project: s.project })), btn('Mit allen Einträgen kopieren', () => createDialog(t, { project: s.project, copy: s })),
    btn('Projekt ändern', () => { const p = projectPick(s.project); dialog('Projekt ändern', p.box, row(closeBtn(), btn('Speichern', async () => {
      try { const { id, ...d } = s; const to = await p.get(), pdfs = files.filter(f => f.sheet === id && f.project !== to); await store.put('sheets', id, { ...d, project: to }); for (const { id: pid, ...rest } of pdfs) await store.put('files', pid, { ...rest, project: to, name: freeName(to, rest.name) }); $('dlg').close(); } catch (x) { typeof x === 'string' ? toast(x) : nope(x); } }, { className: 'main' }))); }),
    btn('Löschen', () => dialog('„' + s.name + '“ löschen?', el('p', { textContent: 'Der Zettel und seine Einträge sind danach weg. Die Vorlage und eine gesicherte PDF bleiben.' }), row(closeBtn(), btn('Löschen', () => removeSheet(s), { className: 'main' }))))), row(closeBtn('Schließen')));
}
async function removeSheet(s) {
  $('dlg').close();
  try { await store.del('sheets', s.id); await dropBlob(s.asset, s.id); } catch (e) { console.warn(e); toast('Löschen hat nicht geklappt. Bitte noch einmal versuchen.'); }
}
async function dropBlob(asset, gone) {
  if (!templates.some(t => t.asset === asset && t.id !== gone) && !sheets.some(s => s.asset === asset && s.id !== gone)) await store.delBlob(asset);
}

/* opt: { day, project, copy } wird bis zum Anlegen weitergereicht. */
function newDialog(kind, opt = {}) {
  if (!ready) return;
  const own = templates.filter(t => kindOf(t) === kind).sort((a, b) => b.made - a.made), box = el('div', { className: 'stack' }), builtin = own.find(t => t.simple);
  if (kind === 'urlaub' && own.length === 1) return createDialog(own[0], opt);
  for (const t of own) box.append(el('div', { className: 'tpl' }, btn(t.name, () => createDialog(t, opt)), btn('Entfernen', async () => {
    try { await store.del('templates', t.id); await dropBlob(t.asset, t.id); $('dlg').close(); toast('Vorlage entfernt. Vorhandene Zettel bleiben.'); } catch (e) { nope(e); }
  }, { ariaLabel: 'Vorlage ' + t.name + ' entfernen' })));
  const buttons = row(closeBtn(), btn('PDF laden', () => { fileFor = { ...opt, kind }; $('file').click(); }, { className: 'main' }));
  if (!builtin && FORMS[kind]) buttons.children[0].after(btn('Einfache Vorlage', async () => importPdf({ name: KINDS[kind], kind, simple: true }, await simpleForm(kind), opt)));
  dialog(kind === 'mass' ? 'Neues Aufmaß' : 'Neuer ' + KINDS[kind], el('p', { textContent: own.length ? 'Vorlage wählen oder eine neue PDF laden.' : 'Lade deine leere PDF. Sie bleibt als Vorlage gespeichert.' + (FORMS[kind] ? ' Ohne eigene PDF nimmst du die einfache Vorlage.' : '') }), box, buttons);
}

async function importPdf(tpl, bytes, opt) {
  try { const p = await readPdf(bytes), names = await p.getFieldObjects(); if (names?.['Baustelle FunktionRow1']) tpl = { ...tpl, layout: 'schein' }; await p.destroy(); }
  catch (e) { return toast(e?.name === 'PasswordException' ? 'Diese PDF ist mit einem Passwort gesperrt. Bitte eine Version ohne Passwort laden.' : 'Diese Datei lässt sich nicht als PDF öffnen.'); }
  try {
    toast('PDF wird gespeichert …');
    const t = { ...tpl, asset: await store.upload(bytes), made: Date.now() };
    await store.put('templates', newId(), t); $('toast').hidden = true; createDialog(t, opt);
  } catch (e) { nope(e); }
}

const keepMe = name => { if (name && name !== myName) { myName = name; store.put('settings', 'me', { name }).catch(e => console.warn(e)); } };
function createDialog(t, opt = {}) {
  if (kindOf(t) === 'urlaub' && t.layout && !opt.copy) return leaveDialog(t);
  const kind = kindOf(t), weekly = kind === 'woche', p = projectPick(opt.project), day = el('input', { type: 'date', id: 'n-day', value: opt.day || isoDay(weekly ? monday(new Date()) : new Date()) }), name = el('input', { id: 'n-name' });
  const me = weekly && t.layout && !opt.copy && !myName ? el('input', { id: 'n-me', autocomplete: 'name', placeholder: 'Vor- und Nachname' }) : null;      // fehlt der eigene Name noch, gleich hier fragen
  const single = isSingle(kind), old = opt.copy?.f || {}, client = el('input', { id: 'n-client', value: old.Anschrift || '', autocomplete: 'off', placeholder: 'Name des Kunden' }), address = el('input', { id: 'n-address', value: old.undefined || '', autocomplete: 'off', placeholder: 'Straße, PLZ Ort' });
  const hasFlat = x => Object.values(old).includes(x.text), flats = kind === 'notdienst' ? FLAT.map(x => [x, el('input', { type: 'checkbox', id: 'n-flat-' + x.row, checked: hasFlat(x) })]) : [];
  const times = kind === 'notdienst' ? longTimes(old.MitarbeiterRow6).map((value, i) => el('input', { type: 'time', id: i ? 'n-to' : 'n-from', value })) : [], timed = times.some(x => x.value);
  const auto = () => weekly ? `${KINDS.woche} KW ${week(fromIso(day.value))}` : autoName(kind, single ? client.value.trim() : p.name(), day.value);
  let own = false; const again = () => { if (!own && day.value) name.value = auto(); }; again();
  name.oninput = () => own = true; day.onchange = again; p.select.addEventListener('change', again); p.input.oninput = client.oninput = again;
  /* Nachteinsätze gehen über Mitternacht. Dauert das länger als 12 Stunden (z. B. 22 bis 20 Uhr), ist es ein Vertipper: so etwas darf nicht zum Kunden. */
  const overNight = () => { if (!times.length || !times[0].value || !times[1].value || times[1].value >= times[0].value) return 0; const m = t => t.split(':').reduce((a, b) => a * 60 + +b); return (m(times[1].value) + 1440 - m(times[0].value)) / 60; };
  const make = btn('Anlegen', async () => {
    if (times.length && times[0].value && times[0].value === times[1].value) return toast('„Von“ und „Bis“ sind gleich.');
    if (overNight() > 12) return toast(`Bitte die Uhrzeit prüfen: Das wären ${num(overNight())} Stunden.`, 8000);
    if (!day.value) return toast('Bitte ein Datum wählen.'); if (times.length && !times[0].value !== !times[1].value) return toast('Bitte bei der Uhrzeit „Von“ und „Bis“ eintragen.');
    make.disabled = true; const id = newId(); if (me) keepMe(me.value.trim());
    try {
      const proj = noProject(kind) ? '' : await p.get(), copy = opt.copy && copyOf(opt.copy, kind, day.value, proj), f = copy ? copy.f : t.layout ? prefillOwn(t.layout, kind, day.value, proj) : t.simple ? prefill(kind, day.value, proj) : {};
      if (single) Object.assign(f, { Anschrift: client.value.trim(), undefined: address.value.trim() }, !opt.copy && { DatumRow1: deDay(fromIso(day.value)) });
      if (times[0]?.value) Object.assign(f, { 'Baustelle FunktionRow6': 'Uhrzeit', MitarbeiterRow6: times.map(x => shortTime(x.value)).join('-') });
      else if (timed) f['Baustelle FunktionRow6'] = f.MitarbeiterRow6 = '';
      for (const [x, box] of flats) if (box.checked !== hasFlat(x)) for (const [k, v] of Object.entries(flatFields(x))) f[k] = box.checked ? v : '';
      const s = { kind, project: proj, name: name.value.trim() || auto(), day: day.value, asset: t.asset, tplName: t.name, layout: t.layout || '', simple: !!t.simple, made: Date.now(), f, i: copy ? copy.i : [] };
      await store.put('sheets', id, s); if (!sheets.some(x => x.id === id)) sheets.push({ ...s, id });
      if (tab === 'stunden') tab = 'woche'; part = kind;
      openSheet(id);
    } catch (x) { make.disabled = false; typeof x === 'string' ? toast(x) : nope(x); }
  }, { className: 'main' });
  dialog(KINDS[kind] + ' anlegen', el('label', {}, weekly ? 'Woche ab' : 'Datum', day), ...(single ? [el('label', {}, 'Kunde', client), el('label', {}, 'Anschrift', address), times.length ? el('div', { className: 'pair half' }, el('label', {}, 'Uhrzeit von', times[0]), el('label', {}, 'Uhrzeit bis', times[1])) : '', ...flats.map(([x, box]) => el('label', { className: 'tick' }, box, x.text + (x.price ? ` (${x.price} €)` : '')))] : noProject(kind) ? [] : [p.box]), me ? el('label', {}, 'Mein Name (steht bei Anschrift)', me) : '', el('label', {}, 'Name', name), row(closeBtn(), make));
}

/* ---------- Urlaubsantrag: Name und Zeiträume eingeben, auf dem Schein steht je Woche eine Zeile. ---------- */
/* Gesetzliche Feiertage in Hessen */
function holiday(d) {
  const y = d.getFullYear(), g = y % 19, c = y / 100 | 0, h = (c - (c / 4 | 0) - ((8 * c + 13) / 25 | 0) + 19 * g + 15) % 30, i = h - (h / 28 | 0) * (1 - (29 / (h + 1) | 0) * ((21 - g) / 11 | 0));
  const n = i - (y + (y / 4 | 0) + i + 2 - c + (c / 4 | 0)) % 7, m = 3 + ((n + 40) / 44 | 0), easter = new Date(y, m - 1, n + 28 - 31 * (m / 4 | 0));
  return ['0101', '0105', '0310', '2512', '2612'].includes(two(d.getDate()) + two(d.getMonth() + 1)) || [-2, 1, 39, 50, 60].some(k => isoDay(plus(easter, k)) === isoDay(d));
}
const workday = d => d.getDay() % 6 !== 0 && !holiday(d);
function leaveWeeks(spans) {
  const days = new Set(), weeks = new Map();
  for (const [from, to] of spans) for (let d = fromIso(from); isoDay(d) <= to; d = plus(d, 1)) if (workday(d)) days.add(isoDay(d));
  for (const day of [...days].sort()) { const k = isoDay(monday(fromIso(day))); weeks.set(k, [...(weeks.get(k) || []), day]); }
  return [...weeks].map(([mon, l]) => {
    const runs = []; for (const day of l) { const last = runs.at(-1); if (last && isoDay(plus(fromIso(last[1]), 1)) === day) last[1] = day; else runs.push([day, day]); }
    const short = s => deDay(fromIso(s)).slice(0, 6), end = l.at(-1);
    return { week: 'KW ' + week(fromIso(mon)), n: l.length, text: runs.map(([x, y]) => { const last = y === end ? deDay(fromIso(y)) : short(y); return x === y ? last : (x.slice(0, 4) === end.slice(0, 4) ? short(x) : deDay(fromIso(x))) + ' bis ' + last; }).join(', ') };
  });
}
const dayCount = n => n === 1 ? '1 Tag' : n + ' Tage';
function leaveDialog(t) {
  const name = el('input', { id: 'u-name', value: myName, autocomplete: 'name', placeholder: 'Vor- und Nachname' }), box = el('div'), sum = el('p', { id: 'u-sum', role: 'status' }), spans = [];
  const read = () => spans.filter(([x]) => x.value).map(([x, y]) => [x.value, y.value || x.value]);
  const count = () => { const w = read().some(([x, y]) => y < x) ? [] : leaveWeeks(read()); sum.textContent = w.length ? `${dayCount(w.reduce((n, x) => n + x.n, 0))} Urlaub, ohne Wochenenden und Feiertage` : 'Wochenenden und Feiertage zählen nicht mit.'; };
  const add = () => {
    const n = spans.length + 1, x = el('input', { type: 'date', id: 'u-from-' + n }), y = el('input', { type: 'date', id: 'u-to-' + n });
    x.onchange = () => { y.min = x.value; if (!y.value || y.value < x.value) y.value = x.value; count(); }; y.onchange = count;
    spans.push([x, y]); box.append(el('div', { className: 'pair half' }, el('label', {}, 'Von', x), el('label', {}, 'Bis', y)));
  };
  add(); count();
  const make = btn('Anlegen', async () => {
    const who = name.value.trim(), l = read(); if (!who) return toast('Bitte deinen Namen eintragen.'); if (!l.length) return toast('Bitte die Urlaubstage wählen.');
    if (l.some(([x, y]) => y < x)) return toast('„Bis“ liegt vor „Von“.'); if (l.some(([x, y]) => fromIso(y) - fromIso(x) > 366 * 864e5)) return toast('Ein Zeitraum darf höchstens ein Jahr lang sein.');
    const w = leaveWeeks(l); if (!w.length) return toast('In diesem Zeitraum liegt kein Arbeitstag.'); if (w.length > 24) return toast('Auf den Zettel passen höchstens 24 Wochen.');
    make.disabled = true; const id = newId(), day = l.map(x => x[0]).sort()[0], f = { Anschrift: KINDS.urlaub, undefined: who };
    w.forEach((x, n) => Object.assign(f, n < 6 ? { ['DatumRow' + (n + 1)]: x.week, ['Baustelle FunktionRow' + (n + 1)]: x.text, ['MitarbeiterRow' + (n + 1)]: dayCount(x.n) }
      : { ['MengeRow' + (n - 5)]: x.week, ['Einheit Bezeichnung des Arbeitsvorganges bzw MaterialRow' + (n - 5)]: x.text, ['MitarbeiterMaterialRow' + (n - 5)]: dayCount(x.n) }));
    try {
      keepMe(who);
      const s = { kind: 'urlaub', project: '', name: autoName('urlaub', '', day), day, asset: t.asset, tplName: t.name, layout: t.layout, simple: false, made: Date.now(), f, i: [] };
      await store.put('sheets', id, s); if (!sheets.some(x => x.id === id)) sheets.push({ ...s, id }); part = 'urlaub';
      offerWeeks(l, id);
    } catch (e) { make.disabled = false; nope(e); }
  }, { className: 'main' });
  dialog('Urlaub beantragen', el('label', {}, 'Name', name), box, btn('+ Weiterer Zeitraum', add), sum, row(closeBtn(), make));
}

/* Nach dem Urlaubsantrag auf Wunsch die Stundenzettel schreiben: je Woche einer. Vorhandene Einträge und Zettel bleiben. */
function offerWeeks(spans, leave) {
  const t = templates.filter(t => kindOf(t) === 'woche').sort((a, b) => b.made - a.made)[0]; if (!t) return openSheet(leave);
  const off = new Set();
  for (const [from, to] of spans) for (let d = fromIso(from); isoDay(d) <= to; d = plus(d, 1)) if (workday(d)) off.add(isoDay(d));
  const mondays = [...new Set([...off].sort().map(d => isoDay(monday(fromIso(d)))))];
  const yes = btn('Ja, schreiben', async () => {
    yes.disabled = true; let made = 0; const had = [];
    try {
      for (const mon of mondays) {
        for (let i = 0; i < 5; i++) {
          const d = plus(fromIso(mon), i), day = isoDay(d), what = off.has(day) ? 'Urlaub' : holiday(d) ? 'Feiertag' : '';
          if (!what || hours.some(e => e.day === day)) continue;
          const id = newId(), e = { day, project: '', site: what, boss: '', who: '', from: '', to: '', pause: 0, h: target(day), note: '', made: Date.now() };
          await store.put('hours', id, e); if (!hours.some(x => x.id === id)) hours.push({ ...e, id });
        }
        const kw = week(fromIso(mon));
        if (sheets.some(s => kindOf(s) === 'woche' && !s.project && isoDay(monday(fromIso(s.day))) === mon)) { had.push('KW ' + kw); continue; }
        const id = newId(), f = t.layout ? prefillOwn(t.layout, 'woche', mon, '') : prefill('woche', mon, '');
        const s = { kind: 'woche', project: '', name: `${KINDS.woche} KW ${kw}`, day: mon, asset: t.asset, tplName: t.name, layout: t.layout || '', simple: !!t.simple, made: Date.now(), f, i: [] };
        await store.put('sheets', id, s); if (!sheets.some(x => x.id === id)) sheets.push({ ...s, id }); made++;
      }
    } catch (e) { nope(e); }
    $('dlg').close(); await openSheet(leave);
    toast([made ? `${made} Wochenzettel geschrieben, du findest sie unter „Wochenzettel“.` : '', had.length ? `${had.join(', ')} gab es schon: dort „Stunden neu übernehmen“ antippen.` : ''].filter(Boolean).join(' '), 10000);
  }, { className: 'main' });
  dialog('Stundenzettel schreiben?', el('p', { textContent: `Soll für die Urlaubstage gleich der Wochenzettel geschrieben werden? Je Woche einer: ${mondays.map(m => 'KW ' + week(fromIso(m))).join(', ')}.` }),
    row(btn('Nein', () => { $('dlg').close(); openSheet(leave); }), yes));
  drawWork();
}

/* Die einfachen Vorlagen übernehmen Projekt, Datum und beim Wochenzettel die eingetragenen Stunden. */
function prefill(kind, day, proj) {
  if (kind !== 'woche') return { Baustelle: project(proj)?.name || '', Datum: deDay(fromIso(day)) };
  const mon = monday(fromIso(day)), f = { 'Woche vom': deDay(mon), bis: deDay(plus(mon, 6)) }; let sum = 0;
  DAYS.forEach((name, i) => {
    const d = plus(mon, i), l = hours.filter(e => e.day === isoDay(d) && (!proj || e.project === proj)); f[name + ' Datum'] = deDay(d).slice(0, 6); if (!l.length) return;
    const from = l.map(e => e.from).filter(Boolean).sort(), to = l.map(e => e.to).filter(Boolean).sort(), pause = l.reduce((n, e) => n + (e.pause || 0), 0);
    sum += total(l);
    Object.assign(f, { [name + ' Beginn']: from[0] || '', [name + ' Ende']: to.at(-1) || '', [name + ' Pause']: pause ? pause + ' Min.' : '', [name + ' Stunden']: num(total(l)),
      [name + ' Baustellen']: l.filter(siteName).map(e => `${siteName(e)} ${num(e.h)}${e.who ? ' mit ' + e.who : ''}`).join(', ') });
  });
  if (sum) f['Summe Stunden'] = num(sum);
  return f;
}

/* Baustellenzettel wie von Hand: je Tag eine Zeile für mich und eine für jeden Kollegen, mit Funktion und Stunden. */
function crewRows(list) {
  const out = [];
  for (const day of [...new Set(list.map(e => e.day))]) {
    const sum = new Map(), add = (name, h) => sum.set(name, (sum.get(name) || 0) + h), today = list.filter(e => e.day === day);
    for (const e of today) add(myName, e.h);
    for (const e of today) for (const n of e.boss ? [e.boss] : splitNames(e.who)) add(n, e.h);
    for (const [name, h] of sum) out.push({ day, h, what: ROLES[0], who: name ? [name] : [] });
  }
  return out;
}

/* Mitarbeiter bleibt leer, wenn man selbst der Monteur war; als Mitfahrer steht dort der Monteur.
   Die eigenen Vordrucke: Stunden-/Materialschein (Woche, Baustelle, Extra) und Aufmaßblatt.
   Beim Schein ist nur der Kopf je nach Art anders beschriftet. */
const weekHead = mon => `Wochenzettel KW ${week(mon)}, ${deDay(mon).slice(0, 6)} bis ${deDay(plus(mon, 6))}`;
/* Kopie eines Zettels: Datumsangaben wandern mit, der Kopf passt zur neuen Woche oder zum neuen Projekt. Unterschriften gelten nur für das Original. */
function copyOf(old, kind, day, proj) {
  const f = { ...old.f }, weekly = kind === 'woche', from = fromIso(old.day), to = fromIso(day), shift = Math.round(((weekly ? monday(to) : to) - (weekly ? monday(from) : from)) / 864e5);
  for (const [k, v] of Object.entries(f)) {
    const m = /^(DatumRow\d+|MengeRow\d+|Datum|Woche vom|bis)$/.test(k) && /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(v);
    if (m) f[k] = deDay(plus(new Date(+m[3], m[2] - 1, +m[1]), shift));
  }
  if (weekly && /^Wochenzettel KW /.test(f.Anschrift || '')) f.Anschrift = weekHead(monday(to));
  const p = proj !== old.project && project(proj);
  if (p && old.layout === 'aufmass') f.Bauvorhaben = [p.name, p.address].filter(Boolean).join(', ');
  else if (p && old.layout && isJob(kind) && !noProject(kind)) Object.assign(f, headOf(kind, p));
  return { f, i: structuredClone(old.i).filter(x => x.k !== 'sign') };
}
const headOf = (kind, p) => ({ Anschrift: p.client || p.name || '', ...(MARK[kind] && { Text4: MARK[kind] }), undefined: p.address || '', Text5: p.nr || '', 'Kilometer einfache Fahrt': p.km || '' });
function prefillOwn(layout, kind, day, proj) {
  const p = project(proj) || {}, mon = monday(fromIso(day)), end = plus(mon, 6);
  if (layout === 'aufmass') return { Bauvorhaben: [p.name, p.address].filter(Boolean).join(', '), Seite: '1', Datum: deDay(fromIso(day)) };
  const f = kind === 'woche' ? { Anschrift: weekHead(mon), undefined: myName }
    : headOf(kind, p);
  const from = isoDay(mon), to = isoDay(end);
  let l = hours.filter(e => e.day >= from && e.day <= to && (kind === 'woche' ? !proj || e.project === proj : kind === 'bau' && proj && e.project === proj))
    .sort((a, b) => a.day.localeCompare(b.day) || (a.from || '').localeCompare(b.from || '') || a.made - b.made);
  l = kind === 'bau' ? crewRows(l) : l.map(e => ({ day: e.day, h: e.h, what: siteName(e), who: e.boss ? [e.boss] : [] }));
  const rows = 24;      // 6 Zeilen oben und 18 in der Materialtabelle
  /* In jeder Zeile steht nur ein Name und nur eine Baustelle. Reicht der Platz nicht, werden nur Stunden desselben Tags mit gleicher Baustelle und gleichem Namen zusammengezählt. */
  if (l.length > rows && kind === 'woche') l = [...l.reduce((m, e) => { const k = [e.day, e.what, ...e.who].join('|'), old = m.get(k); return m.set(k, old ? { ...old, h: old.h + e.h } : e); }, new Map()).values()];
  if (l.length > rows) toast('Der Zettel hat nur ' + rows + ' Zeilen. Der ' + deDay(fromIso(l[rows].day)) + ' passt nicht mehr darauf.', 9000);
  l.slice(0, 6).forEach((e, n) => Object.assign(f, { ['DatumRow' + (n + 1)]: deDay(fromIso(e.day)), ['Baustelle FunktionRow' + (n + 1)]: e.what, ['MitarbeiterRow' + (n + 1)]: e.who.join(', '), ['StdRow' + (n + 1)]: e.h ? num(e.h) : '' }));
  const split = layout === 'schein2';      // eigener Wochenzettel-Vordruck: rechts neben der Bezeichnung ist Platz für den Monteur
  l.slice(6, rows).forEach((e, n) => Object.assign(f, { ['MengeRow' + (n + 1)]: deDay(fromIso(e.day)), ['Einheit Bezeichnung des Arbeitsvorganges bzw MaterialRow' + (n + 1)]: split ? e.what : [e.what, ...e.who].filter(Boolean).join(', '), ...(split && { ['MitarbeiterMaterialRow' + (n + 1)]: e.who.join(', ') }), ['EinzelpreisRow' + (n + 1)]: e.h ? num(e.h) : '' }));
  return f;
}

/* Stunden nach dem Anlegen geändert: die Stundenzeilen des offenen Zettels neu schreiben, alles andere bleibt.
   Beim Wochenzettel gehören dazu auch die Zeilen mit Datum in der Materialtabelle. */
const hasHours = s => !!s.layout && (kindOf(s) === 'woche' || kindOf(s) === 'bau' && !!project(s.project));
function freshHours(s) {
  const kind = kindOf(s), next = prefillOwn(s.layout, kind, s.day, s.project), f = { ...s.f }, mat = 'Einheit Bezeichnung des Arbeitsvorganges bzw MaterialRow';
  if (!next.DatumRow1) return null;
  const top = n => ['DatumRow', 'Baustelle FunktionRow', 'MitarbeiterRow', 'StdRow'].map(k => k + n), low = n => ['MengeRow', mat, 'MitarbeiterMaterialRow', 'EinzelpreisRow'].map(k => k + n);
  /* Eine von Hand geänderte Funktion bleibt beim selben Tag und Namen. */
  if (kind === 'bau') {
    const key = (f, n) => (f['DatumRow' + n] || '') + '|' + (f['MitarbeiterRow' + n] || ''), roles = new Map();
    for (let n = 1; n <= 6; n++) if (s.f['Baustelle FunktionRow' + n]) roles.set(key(s.f, n), s.f['Baustelle FunktionRow' + n]);
    for (let n = 1; n <= 6; n++) { const old = next['StdRow' + n] && roles.get(key(next, n)); if (old) next['Baustelle FunktionRow' + n] = old; }
  }
  for (let n = 1; n <= 6; n++) for (const k of top(n)) f[k] = next[k] || '';
  /* Zeilen in der Materialtabelle: neue Stunden schreiben, frühere Stundenzeilen leeren, Material und Texte bleiben. */
  const hourLine = n => /^\d\d\.\d\d\.\d{4}$/.test(s.f['MengeRow' + n] || '') || kind === 'bau' && /^[\d.]+,\d\d$/.test(s.f['EinzelpreisRow' + n] || '') && ROLES.some(r => (s.f[mat + n] || '').startsWith(r + ', '));
  if (kind !== 'bau') { for (let n = 1; n <= 18; n++) if (next['EinzelpreisRow' + n] || next['MengeRow' + n] || hourLine(n)) for (const k of low(n)) f[k] = next[k] || ''; return f; }
  /* Beim Baustellenzettel steht dort auch Material: Stundenzeilen kommen nur in freie Zeilen oder ersetzen frühere Stundenzeilen. */
  for (let n = 1; n <= 18; n++) if (hourLine(n)) for (const k of low(n)) f[k] = '';
  let to = 1;
  for (let n = 1; n <= 18 && next['MengeRow' + n]; n++, to++) {
    while (to <= 18 && low(to).some(k => f[k])) to++;
    if (to > 18) { toast('Unten ist kein Platz für alle Stunden. Bitte den Zettel prüfen.', 9000); break; }
    low(n).forEach((k, i) => f[low(to)[i]] = next[k] || '');
  }
  return f;
}
function refreshHours() {
  select(null); const s = cur.sheet, f = freshHours(s); if (!f) return toast('Für diese Woche sind keine Stunden eingetragen. Der Zettel bleibt, wie er ist.');
  if ([...new Set([...Object.keys(f), ...Object.keys(s.f)])].every(k => (f[k] ?? '') === (s.f[k] ?? ''))) return toast('Die Stunden auf dem Zettel sind schon aktuell.');
  dialog('Stunden neu übernehmen?', el('p', { textContent: 'Die Zeilen mit Datum und Stunden werden aus deinen eingetragenen Stunden neu geschrieben. Was du dort von Hand geändert hast, wird ersetzt. Alles andere bleibt, und mit „Rückgängig“ kommst du zurück.' }),
    row(closeBtn(), btn('Übernehmen', () => { $('dlg').close(); const b = state(); s.f = f; changed(b); drawMarks(); toast('Stunden übernommen.'); }, { className: 'main' })));
}

/* ---------- Projekte ---------- */
/* Kundendienst, Notdienst und Urlaub haben ohne Projekt je einen eigenen Ordner: '-kunden', '-notdienst', '-urlaub'. */
const OWN = Object.keys(KINDS).filter(noProject).map(k => NONE + k);
const kindOfPdf = f => KINDS[f.kind] ? f.kind : kindOf(sheets.find(s => s.id === f.sheet) || {});
/* Der Zettel, wenn er nach dem Sichern seiner neuesten PDF noch geändert wurde. */
const newerSheet = f => { const s = sheets.find(s => s.id === f.sheet); return s?.edited > f.made && !files.some(x => x.sheet === f.sheet && x.made > f.made) ? s : null; };
const folderOf = (proj, kind) => project(proj) ? proj : noProject(kind) ? NONE + kind : NONE;
const folderName = id => project(id)?.name || (OWN.includes(id) ? TABS[id.slice(1)] : 'Ohne Projekt');
const inFolder = (l, id) => l.filter(x => folderOf(x.project, l === files ? kindOfPdf(x) : l === hours ? '' : kindOf(x)) === id);
const fileNamed = (proj, name) => inFolder(files, folderOf(proj, kindOf(cur.sheet))).find(f => f.name.toLowerCase() === name.toLowerCase());
/* Kundendienst und Notdienst heißen nach dem Kunden, alles andere nach der Zettelart. */
const autoName = (kind, name, day) => [isSingle(kind) && name ? '' : KINDS[kind], name, deDay(fromIso(day))].filter(Boolean).join(' ');
function freeName(proj, name) { let t = name, n = 2; while (fileNamed(proj, t)) t = `${name} (${n++})`; return t; }
function projectsView() {
  const line = (id, name) => { const s = inFolder(sheets, id).length, h = total(inFolder(hours, id)); return el('div', { className: 'card' }, el('button', { className: 'open', onclick: () => go('projekte', id) }, name, el('small', { textContent: `${s} Zettel · ${inFolder(files, id).length} PDF · ${num(h)} Std.` }))); };
  const out = [...projects].sort((a, b) => a.name.localeCompare(b.name, 'de')).map(p => line(p.id, p.name));
  for (const id of [...OWN, NONE]) if ([sheets, hours, files].some(l => inFolder(l, id).length)) out.push(line(id, folderName(id)));
  return out.length ? out : [el('p', { className: 'empty', textContent: 'Noch keine Projekte. Lege für jede Baustelle ein Projekt an. In seinem Ordner findest du dann alle Zettel und Stunden dazu.' })];
}
/* Alles, was ein Ordner zeigt. Ein Wochenzettel gehört zu mehreren Projekten: Er steht in jedem Ordner, dessen Baustelle darin vorkommt. */
function content(l, id) {
  /* Der Name steht allein, mit Stunden ("Haus 4,00 / Hof 2,00") oder vor dem Monteur. Er darf selbst Komma und Schrägstrich enthalten.
     aka: frühere Namen eines umbenannten Projekts, damit alte Wochenzettel im Ordner bleiben. */
  const p = project(id), names = p ? [p.name, ...(p.aka || [])].map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') : '';
  const named = p && new RegExp(`(^|[,/] )(${names})(?=$| \\d+,\\d\\d($| /)|, | / )`, 'i');
  const onWeek = s => !!s && !!named && kindOf(s) === 'woche' && Object.entries(s.f || {}).some(([k, v]) => /^(Baustelle Funktion|Einheit Bezeichnung)/.test(k) && typeof v === 'string' && named.test(v.trim()));
  return [...new Set([...inFolder(l, id), ...l.filter(x => onWeek(l === files ? sheets.find(s => s.id === x.sheet) : x))])].sort(byDay);
}
function folderNew(id) {
  dialog('Neu in „' + folderName(id) + '“', el('div', { className: 'stack' }, ...Object.entries(KINDS).filter(([k]) => !noProject(k)).map(([k, n]) => btn(n, () => newDialog(k, { project: id })))), row(closeBtn()));
}
function folderMenu(id) {
  const filled = content(sheets, id).length || content(files, id).length;
  dialog(folderName(id), el('div', { className: 'stack' }, filled ? btn('Ordner speichern', () => saveFolder(id)) : '', btn('Bearbeiten', () => projectDialog(project(id))), btn('Löschen', () => dropProject(project(id)))), row(closeBtn('Schließen')));
}
function folderView() {
  const pdfs = content(files, folder), mine = content(sheets, folder), h = inFolder(hours, folder).sort(byDay), out = [];
  if (folder[0] === NONE && (mine.length || pdfs.length)) out.push(el('div', { className: 'week' }, btn('Ordner speichern', () => saveFolder(folder))));
  /* Reiter: je Zettelart die Zettel und ihre gesicherten PDFs. Die drei wichtigsten immer, alles andere nur, wenn etwas darin liegt. */
  const own = OWN.includes(folder), main = own ? [folder.slice(1)] : ['bau', 'woche', 'mass'];
  const pdfCard = f => el('div', { className: 'card' }, el('button', { className: 'open', onclick: () => pdfDialog(f) }, f.name + '.pdf', el('small', { textContent: 'gesichert am ' + deDay(new Date(f.made)) + (newerSheet(f) ? ' · Zettel danach geändert, bitte neu sichern' : '') })), iconBtn('down', () => withPdf(f, loadDown), f.name), iconBtn('mail', () => withPdf(f, mailDialog), f.name));
  const parts = [...main, ...Object.keys(KINDS).filter(k => !main.includes(k))].map(k => {
    const s = mine.filter(x => kindOf(x) === k), d = pdfs.filter(x => kindOfPdf(x) === k);
    return [k, TABS[k], s.length + d.length, () => [...s.map(x => sheetCard(x)), ...(d.length ? [el('h3', { textContent: 'Gesicherte PDFs' }), ...d.map(pdfCard)] : [])], main.includes(k)];
  });
  parts.push(['stunden', 'Stunden', h.length, () => [el('h3', { textContent: `Zusammen ${num(total(h))}` }), ...h.map(e => hourCard(e, 0, 0, true))]]);
  const shown = parts.filter(p => p[2] || p[4]), now = shown.find(p => p[0] === part) || shown.find(p => p[2]) || shown[0];
  if (!own) out.push(el('div', { className: 'parts', role: 'group', ariaLabel: 'Inhalt des Ordners' }, ...shown.map(([k, name, n]) => { const b = btn(name, () => { part = k; drawWork(); }, { ariaPressed: String(k === now[0]) }); if (n) b.append(el('small', { textContent: n })); return b; })));
  out.push(...(now[2] ? now[3]() : [el('p', { className: 'empty', textContent: `Hier liegt noch kein ${KINDS[now[0]]}.` })]));
  return out;
}
function projectDialog(p) {
  if (!ready) return; const name = el('input', { id: 'pr-name', value: p?.name || '', autocomplete: 'off' });
  const more = [['client', 'Kunde'], ['address', 'Anschrift'], ['nr', 'Auftrags-/Projekt-Nr.'], ['km', 'Kilometer einfache Fahrt']].map(([k, t]) => [k, t, el('input', { id: 'pr-' + k, value: p?.[k] || '', autocomplete: 'off' })]);
  const save = btn('Speichern', async () => {
    const n = name.value.trim(); if (!n) return toast('Bitte einen Namen eintragen.');
    if (projects.some(x => x.id !== p?.id && x.name.toLowerCase() === n.toLowerCase())) return toast('Dieses Projekt gibt es schon.');
    save.disabled = true; const { id, ...d } = p || {}; if (p && !sameName(p.name, n)) d.aka = [...new Set([...(d.aka || []), p.name])].filter(x => !sameName(x, n));
    try { await store.put('projects', id || newId(), { made: Date.now(), ...d, name: n, ...Object.fromEntries(more.map(([k, , x]) => [k, x.value.trim()])) }); $('dlg').close(); } catch (e) { save.disabled = false; nope(e); }
  }, { className: 'main' });
  dialog(p ? 'Projekt bearbeiten' : 'Neues Projekt', el('label', {}, 'Name der Baustelle', name), ...more.map(([, t, x]) => el('label', {}, t, x)), row(closeBtn(), save)); name.focus();
}
function dropProject(p) {
  dialog('„' + p.name + '“ löschen?', el('p', { textContent: 'Nur der Ordner wird gelöscht. Seine Zettel, PDFs und Stunden bleiben und stehen dann unter „Ohne Projekt“.' }),
    row(closeBtn(), btn('Löschen', async () => { try {
      /* Die Stunden behalten den Namen der Baustelle. */
      for (const { id, ...d } of hours.filter(e => e.project === p.id)) await store.put('hours', id, { ...d, site: p.name });
      await store.del('projects', p.id); $('dlg').close(); } catch (e) { nope(e); } }, { className: 'main' })));
}
async function withPdf(f, use) { try { use(f.name, await store.read(f.asset)); } catch (e) { console.warn(e); toast('Die PDF konnte nicht geladen werden.'); } }
/* Gesicherte PDF ansehen, laden oder löschen. */
async function pdfDialog(f) {
  const pages = el('div', { className: 'pages' }, el('p', { textContent: 'PDF wird geöffnet …' })); let bytes;
  const load = iconBtn('down', () => loadDown(f.name, bytes)), send = iconBtn('mail', () => mailDialog(f.name, bytes)); load.disabled = send.disabled = true;
  dialog(f.name, pages, row(btn('Löschen', () => dialog('PDF löschen?', el('p', { textContent: `„${f.name}.pdf“ wird aus dem Ordner gelöscht. Der Zettel selbst bleibt.` }), row(closeBtn(), btn('Löschen', async () => {
    try { await store.del('files', f.id); $('dlg').close(); await store.delBlob(f.asset); } catch (e) { nope(e); } }, { className: 'main' })))), load, send, closeBtn('Schließen')));
  try {
    bytes = await store.read(f.asset); load.disabled = send.disabled = false; const src = await readPdf(bytes), out = [];
    for (let n = 1; n <= src.numPages; n++) {
      const page = await src.getPage(n), vp = page.getViewport({ scale: 1600 / Math.max(page.view[2] - page.view[0], page.view[3] - page.view[1]) }), c = el('canvas', { width: vp.width, height: vp.height });
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; out.push(c);
    }
    pages.replaceChildren(...out); src.destroy();
  } catch (e) { console.warn(e); pages.replaceChildren(el('p', { textContent: 'Die PDF konnte nicht geladen werden.' })); }
}

/* ---------- Einstellungen: eigener Name, feste E-Mail-Adresse, Mitarbeiter ---------- */
function settingsView() {
  const name = el('input', { id: 's-name', value: myName, autocomplete: 'name', placeholder: 'Vor- und Nachname' }), mail = el('input', { id: 's-mail', type: 'email', value: mailFixed ? mailTo : '', autocomplete: 'email', placeholder: 'name@firma.de' });
  const keep = async (id, data) => { try { await store.put('settings', id, data); toast('Gespeichert.'); } catch (e) { nope(e); } };
  name.onchange = () => { myName = name.value.trim(); keep('me', { name: myName }); };
  mail.onchange = () => { const t = mail.value.trim(); if (t && !mail.checkValidity()) return toast('Diese E-Mail-Adresse stimmt nicht.'); mailTo = t; mailFixed = !!t; keep('mail', { to: t, fixed: mailFixed }); };
  const words = el('input', { id: 's-words', value: ownWords.join(', '), autocomplete: 'off', placeholder: 'z. B. Wago, Unterputz' });
  words.onchange = () => { ownWords = splitNames(words.value); allowWords(); keep('words', { list: ownWords }); };
  const pick = (id, options, value) => { const s = el('select', { id }, ...Object.entries(options).map(([k, [t]]) => el('option', { value: k, textContent: t }))); s.value = value; return s; };
  const color = pick('s-pen-color', PENS, pen.color), size = pick('s-pen-size', SIZES, pen.size);
  size.value ||= 'normal';
  color.onchange = size.onchange = () => { const d = { color: color.value, size: size.value }; setPen(d); settings = [...settings.filter(s => s.id !== 'pen'), { id: 'pen', ...d }]; keep('pen', d); };
  const sum = el('p', { className: 'hint', id: 's-sum' }), showSum = l => sum.textContent = `Zusammen ${num(l.reduce((a, b) => a + b, 0))} Stunden pro Woche. Was darüber liegt, zählt als Überstunden.`;
  const days = contract().map((h, i) => el('input', { id: 's-work-' + i, value: h.toLocaleString('de-DE'), inputMode: 'decimal', autocomplete: 'off' })); showSum(contract());
  days.forEach(x => x.onchange = () => {
    const l = days.map(d => +d.value.trim().replace(',', '.')); if (days.some(d => !d.value.trim()) || l.some(h => !(h >= 0 && h <= 24))) return toast('Bitte je Tag eine Stundenzahl von 0 bis 24 eintragen.');
    showSum(l); settings = [...settings.filter(s => s.id !== 'work'), { id: 'work', days: l }]; keep('work', { days: l });
  });
  const fresh = el('input', { id: 's-person', autocomplete: 'off', placeholder: 'Name', ariaLabel: 'Name des neuen Mitarbeiters' });
  const add = async e => {
    e.preventDefault(); const n = fresh.value.replace(/,/g, ' ').trim(); if (!n) return toast('Bitte einen Namen eintragen.');
    if (people.some(p => sameName(p.name, n))) return toast('Diesen Namen gibt es schon.');
    try { await keepName(n); drawWork(); $('s-person')?.focus(); } catch (x) { nope(x); }
  };
  const list = [...people].sort((x, y) => x.name.localeCompare(y.name, 'de')).map(p => el('div', { className: 'card' }, el('span', { className: 'who', textContent: p.name }), btn('Ändern', () => personDialog(p), { ariaLabel: p.name + ' ändern' }), btn('Löschen', async () => {
    try { await store.del('people', p.id); people = people.filter(x => x.id !== p.id); drawWork(); toast(`„${p.name}“ ist aus der Liste gelöscht. Vorhandene Zettel bleiben.`); } catch (e) { nope(e); }
  }, { ariaLabel: p.name + ' löschen' })));
  return [el('div', { className: 'set' }, el('label', {}, 'Mein Name (für Wochenzettel und Urlaubsanträge)', name), el('label', {}, 'Empfänger-E-Mail, z. B. Büro (steht am Computer beim Senden schon drin)', mail), el('label', {}, 'Eigene Wörter (gelten bei der Rechtschreibung als richtig)', words), el('label', {}, 'Schriftfarbe auf den Zetteln', color), el('label', {}, 'Schriftgröße auf den Zetteln', size)), el('h3', { textContent: 'Vertragszeit' }), el('div', { className: 'work' }, ...days.map((x, i) => el('label', {}, DAYS[i].slice(0, 2), x))), sum, el('h3', { textContent: 'Mitarbeiter' }),
    el('form', { className: 'week', onsubmit: add }, fresh, el('button', { className: 'main', textContent: 'Hinzufügen' })), ...(list.length ? list : [el('p', { className: 'empty', textContent: 'Noch keine Mitarbeiter gespeichert.' })]), ...backupView()];
}
function personDialog(p) {
  const name = el('input', { id: 'pe-name', value: p.name, autocomplete: 'off' });
  dialog('Mitarbeiter ändern', el('label', {}, 'Name', name), el('p', { textContent: 'Schon geschriebene Zettel und Stunden behalten den alten Namen.' }), row(closeBtn(), btn('Speichern', async () => {
    const n = name.value.replace(/,/g, ' ').trim(); if (!n) return toast('Bitte einen Namen eintragen.'); if (people.some(x => x.id !== p.id && sameName(x.name, n))) return toast('Diesen Namen gibt es schon.');
    try { await store.put('people', p.id, { name: n }); people = people.map(x => x.id === p.id ? { ...x, name: n } : x); $('dlg').close(); drawWork(); } catch (e) { nope(e); }
  }, { className: 'main' })));
}
