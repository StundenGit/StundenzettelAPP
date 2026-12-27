/* Nur in der Webseiten-Fassung: Daten bleiben auf dem Gerät, Speichern über das Teilen-Menü, Passwort beim ersten Start. */
const touchDevice = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
const deviceStore = localStore;
localStore = () => {
  const base = deviceStore(), full = e => { throw e?.name === 'QuotaExceededError' ? { code: 'quota_exceeded' } : e; };
  navigator.storage?.persist?.().catch(() => {});
  return {
    ...base,
    put: (...a) => base.put(...a).catch(full),
    upload: b => base.upload(b).catch(full),
    async save(name, bytes) {
      const type = /\.zip$/i.test(name) ? 'application/zip' : 'application/pdf', file = new File([bytes], name, { type });
      if (!touchDevice || !navigator.canShare?.({ files: [file] })) return base.save(name, file);
      try { await navigator.share({ files: [file] }); }
      catch (e) { if (e.name === 'NotAllowedError') await tapToShare(file); else throw e.name === 'AbortError' ? { code: 'declined' } : e; }
    }
  };
};
/* Das Teilen-Menü verlangt einen frischen Tipp. Hat das Erstellen zu lange gedauert, fragt die App noch einmal. */
function tapToShare(file) {
  return new Promise((ok, no) => {
    const d = el('dialog'), end = f => { d.close(); d.remove(); f(); };
    d.oncancel = e => { e.preventDefault(); end(() => no({ code: 'declined' })); };
    d.append(el('h2', { textContent: 'Bereit zum Speichern' }), el('p', { textContent: file.name }), row(btn('Abbrechen', () => end(() => no({ code: 'declined' }))), btn('Speichern', () => {
      navigator.share({ files: [file] }).then(() => end(ok), e => end(() => no(e.name === 'AbortError' ? { code: 'declined' } : e)));
    }, { className: 'main' })));
    $('toast').hidden = true; document.body.append(d); d.showModal();
  });
}

/* Die Vordrucke liegen verschlüsselt auf der Webseite (vorlagen.bin: 16 Byte Salz, 12 Byte IV, AES-GCM). Erst das Passwort macht sie lesbar. */
async function unlock(password) {
  const r = await fetch('vorlagen.bin', { cache: 'no-cache' }).catch(() => null); if (!r?.ok) throw 'Die Vorlagen sind nicht erreichbar. Bitte Internetverbindung prüfen.';
  const b = new Uint8Array(await r.arrayBuffer()), base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.toLowerCase().replace(/[^a-z0-9]/g, '')), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b.slice(0, 16), iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, key, b.slice(28))); } catch { throw 'Das Passwort stimmt nicht.'; }
}
function welcome() {
  const word = el('input', { id: 'w-pass', type: 'password', autocomplete: 'current-password', autocapitalize: 'none', spellcheck: false }), run = el('button', { className: 'main', textContent: 'Öffnen' }), note = el('p', { role: 'alert', hidden: true }), show = el('input', { type: 'checkbox', id: 'w-show', onchange: () => { word.type = show.checked ? 'text' : 'password'; } }), d = $('dlg'), stay = e => e.preventDefault();
  const form = el('form', { className: 'stack' }, el('label', {}, 'Passwort', word), el('label', { className: 'tick' }, show, 'Passwort anzeigen'), note,
    el('p', { textContent: 'Du brauchst es auf diesem Gerät nur einmal. Alles, was du einträgst, bleibt nur hier. Sichere es ab und zu unter Einstellungen mit „Alles sichern“.' }),
    touchDevice && !matchMedia('(display-mode: standalone)').matches ? el('p', { textContent: 'Lege die Seite zuerst auf den Startbildschirm und öffne sie dort. Auf dem iPhone geht das in Safari über Teilen und „Zum Home-Bildschirm“. Sonst können die Daten verloren gehen.' }) : '', row(run));
  note.style.cssText = 'color:#b3261e;color:light-dark(#b3261e,#ff8a80);font-weight:600';
  form.onsubmit = async e => {
    e.preventDefault(); if (!word.value.trim()) return word.focus(); run.disabled = true; run.textContent = 'Wird geprüft …'; note.hidden = true;
    try { await restore(await unlock(word.value)); await store.put('settings', 'open', { at: Date.now() }); d.removeEventListener('cancel', stay); document.removeEventListener('keydown', noEsc, true); d.close(); drawWork(); toast('Fertig. Alle Zettel sind da.'); }
    catch (e) { console.warn(e); $('toast').hidden = true; note.textContent = typeof e === 'string' ? e : 'Das hat nicht geklappt. Bitte noch einmal versuchen.'; note.hidden = false; run.disabled = false; run.textContent = 'Öffnen'; word.select(); }
  };
  const noEsc = e => { if (e.key === 'Escape') e.preventDefault(); };
  d.addEventListener('cancel', stay); document.addEventListener('keydown', noEsc, true);
  dialog('Stundenzettel öffnen', form); word.focus();
}
const waiting = setInterval(() => { if (!ready) return; clearInterval(waiting); if (!settings.some(x => x.id === 'open')) welcome(); }, 200);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
/* Passwortabfrage: die App dahinter ist unscharf. */
document.head.insertAdjacentHTML('beforeend', '<style>dialog:has(#w-pass)::backdrop{-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}</style>');
