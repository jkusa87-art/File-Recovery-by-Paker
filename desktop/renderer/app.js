'use strict';
(() => {
  const $ = (s) => document.querySelector(s), T = window.T, api = window.paker, lang = window.PakerI18n.lang;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NAME = { pl: 'Odzyskiwanie plików', en: 'File Recovery', de: 'Dateiwiederherstellung', fr: 'Récupération de fichiers', es: 'Recuperación de archivos', it: 'Recupero file', pt: 'Recuperação de arquivos', nl: 'Bestandsherstel', cs: 'Obnova souborů', sk: 'Obnova súborov', uk: 'Відновлення файлів', ru: 'Восстановление файлов', tr: 'Dosya Kurtarma', zh: '文件恢复' };
  $('#appName').textContent = NAME[lang] || NAME.en; document.title = $('#appName').textContent + ' by Paker';

  const num = (v, d) => v.toLocaleString(lang, { maximumFractionDigits: d, minimumFractionDigits: 0 });
  const size = (n) => { let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return num(n, i && n < 100 ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][i]; };
  const disk = (n) => { let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return num(n, n < 10 ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][i]; };
  const time = (s) => { const h = Math.floor(s / 3600), m = Math.ceil((s % 3600) / 60); return s < 60 ? Math.ceil(s) + ' s' : h ? `${h} h ${m} min` : `${m} min`; };
  const date = (t) => (t ? new Date(t).toLocaleDateString(lang) : '');

  // ───────── komunikaty ─────────
  const ERR = {
    LOCKED: 'Ten dysk jest zaszyfrowany BitLockerem. Odblokuj go w Windows, odśwież listę i wybierz jego literę.', OTHER_DRIVE: 'Nie widzę dysku, którego dotyczyło to szukanie. Podłącz go albo otwórz jego kopię i spróbuj ponownie.',
    EPERM: 'Brak dostępu. Uruchom program jako administrator.', SESSION: 'Ten plik nie zawiera zapisanych wyników szukania.', EEXIST: 'Plik o tej nazwie już istnieje. Podaj inną nazwę.',
    SAME: 'Ten folder leży na dysku, z którego odzyskujesz pliki. Wybierz inny dysk, na przykład pendrive.', UNKNOWN: 'Nie da się sprawdzić, na którym dysku leży ten folder. Wybierz inny.', NONE: 'Wybierz folder na innym dysku, na przykład na pendrivie.',
    ENOSPC: 'Za mało wolnego miejsca. Wybierz inny dysk albo zaznacz mniej plików.', EFBIG: 'Na tym dysku (FAT32) nie zmieści się plik większy niż 4 GB. Wybierz inny dysk.', GONE: 'Dysk nie odpowiada. Podłącz go ponownie i odśwież listę.', MEMORY: 'Zabrakło pamięci. Zamknij inne programy i spróbuj ponownie.'
  };
  Object.assign(ERR, { EACCES: ERR.EPERM, SIZE_UNKNOWN: ERR.GONE, ENOENT: ERR.GONE, ENXIO: ERR.GONE, ENODEV: ERR.GONE, EIO: ERR.GONE, Z_DATA_ERROR: ERR.SESSION, Z_BUF_ERROR: ERR.SESSION });
  const why = (code) => (ERR[code] ? T(ERR[code]) : T('Coś poszło nie tak ({0}). Spróbuj ponownie.', code));
  let shut = null;
  function ask(title, text, btns) { // [[napis, wartość, główny]]; Esc i kliknięcie obok = ostatni przycisk
    if (shut) shut(null);
    return new Promise((ok) => {
      const m = $('#modal'), was = document.activeElement, last = btns[btns.length - 1][1];
      const end = (v) => { m.hidden = true; shut = null; document.removeEventListener('keydown', key, true); m.onclick = null; if (was && was.isConnected) was.focus(); ok(v); }, key = (e) => { if (e.key === 'Escape') { e.preventDefault(); end(last); } };
      shut = end; $('#mTitle').textContent = title; $('#mText').textContent = text; $('#mText').hidden = !text; $('#mBtns').textContent = '';
      for (const [t, v, main] of btns) { const b = document.createElement('button'); b.textContent = t; if (main) b.className = 'main'; b.onclick = () => end(v); $('#mBtns').append(b); }
      m.hidden = false; m.onclick = (e) => { if (e.target === m) end(last); }; document.addEventListener('keydown', key, true); ($('#mBtns .main') || $('#mBtns button')).focus();
    });
  }
  const tell = (title, text) => ask(title, text || '', [['OK', 1, true]]);
  async function call(p) { const r = await p; if (r.error) { await tell(T('Nie udało się'), why(r.error)); return undefined; } return r.ok; }

  // ───────── widoki i animacja ikony ─────────
  let view = 'Start'; const show = (v) => { view = v; for (const x of ['Start', 'Work', 'Results']) $('#v' + x).hidden = x !== v; };
  { let f = 0; const seq = [0, 1, 2, 3, 2, 1], still = matchMedia('(prefers-reduced-motion: reduce)').matches; if (!still) setInterval(() => { if (document.hidden) return; f = (f + 1) % 6; const s = `frames/f${seq[f]}.png`; $('#logo').src = s; if (view === 'Start') $('#hero').src = s; if (view === 'Work') $('#heroWork').src = s; }, 250); }

  // ───────── źródła ─────────
  let src = { drives: [], images: [] }, sel = null, busy = false; const checked = new Set();
  const every = () => src.drives.flatMap((d) => [d, ...d.volumes.map((v) => ({ ...v, media: d.media, hurt: d.hurt, drive: d.id }))]).concat(src.images);
  const cur = () => every().find((s) => s.id === sel) || null;
  const title = (s) => (s.type === 'volume' ? s.name + (s.label ? ' ' + s.label : '') : s.label || T('Cały dysk'));
  function drawSources() {
    const b = (s, cls, name, sub, pills = '') => `<button class="src ${cls}" data-id="${esc(s.id)}" aria-pressed="${s.id === sel}"><b>${esc(name)}</b>${pills}<small>${esc(sub)}</small></button>`;
    const sys = `<span class="pill sys">${esc(T('system'))}</span>`;
    $('#sources').innerHTML = src.images.map((i) => `<div class="drive">${b(i, '', i.label, T('Kopia dysku') + ' · ' + disk(i.size))}</div>`).join('') + (src.drives.map((d) => `<div class="drive">
      ${d.volumes.map((v) => b(v, '', title(v), (v.fs || T('Windows nie rozpoznaje zawartości')) + ' · ' + disk(v.size), v.system ? sys : '')).join('')}
      ${b(d, d.volumes.length ? 'vol' : '', T('Cały dysk'), [d.label, d.media === 'SSD' || d.media === 'HDD' ? d.media : '', disk(d.size)].filter(Boolean).join(' · '), d.hurt ? `<span class="pill bad">${esc(T('zły stan'))}</span>` : '')}</div>`).join('') || `<p class="muted">${esc(T('Nie znaleziono dysków.'))}</p>`);
  }
  function drawStart() {
    const s = cur(), w = []; $('#pick').textContent = s ? title(s) + ' · ' + disk(s.size) : T('Wybierz po lewej dysk, z którego zniknęły pliki.');
    if (s && s.type !== 'image') {
      if (s.hurt) w.push('Ten dysk może być uszkodzony. Najpierw zrób jego kopię, a plików szukaj w kopii.');
      if (s.system) w.push('Na tym dysku działa system, który stale coś zapisuje. Najbezpieczniej podłączyć ten dysk do innego komputera i szukać tam.');
      if (s.type === 'volume' && !s.fs) w.push('Nie formatuj tego dysku. Wybierz głębokie szukanie. Jeśli jest zaszyfrowany BitLockerem, najpierw odblokuj go w Windows.');
      if (s.media === 'SSD') w.push('To dysk SSD. System zwykle szybko czyści miejsce po skasowanych plikach (TRIM), więc szanse są mniejsze.');
    }
    $('.keep').hidden = !!s && s.type === 'image'; $('#warn').innerHTML = w.map((x) => `<li>${esc(T(x))}</li>`).join(''); $('#warn').hidden = !w.length;
    $('#fast').disabled = $('#deep').disabled = !s || busy; $('#copy').disabled = !s || busy || s.type === 'image';
  }
  const redraw = () => { drawSources(); drawStart(); };
  const take = (r) => { src = { drives: r.drives, images: r.images }; if (!cur()) sel = null; };
  async function refresh() {
    if (busy) return; busy = true; $('#refresh').disabled = true; drawStart(); if (!src.drives.length) $('#sources').innerHTML = `<p class="muted">${esc(T('Szukam dysków…'))}</p>`;
    const r = await api.list(); busy = false; $('#refresh').disabled = false; checked.clear(); if (r.error) { redraw(); await tell(T('Nie udało się'), T('Windows nie podał listy dysków. Uruchom komputer ponownie i spróbuj jeszcze raz.')); return; }
    take(r.ok); $('#note').hidden = r.ok.admin; $('#note').textContent = T(ERR.EPERM); redraw();
  }
  async function choose(id) {
    if (view === 'Work') return; if (view === 'Results' && !(await leave())) return;
    sel = id; redraw(); const s = cur(), d = s && (s.type === 'drive' ? s.id : s.drive); if (!d || checked.has(d)) return; checked.add(d);
    const r = await api.smart(d); if (!r.ok) return; const x = src.drives.find((q) => q.id === d); if (x && x.hurt !== r.ok.hurt) { x.hurt = r.ok.hurt; redraw(); }
  }

  // ───────── praca w toku ─────────
  const WORK = { names: 'Szukam skasowanych plików', content: 'Przeszukuję cały dysk po zawartości', save: 'Zapisuję odzyskane pliki', image: 'Robię kopię dysku' };
  let t0 = 0, p0 = 0, stage = '', stopping = false, unsaved = false;
  async function work(first, run) { busy = true; stage = first; stopping = false; t0 = 0; $('#wTitle').textContent = T(WORK[first]); $('#wBar').style.width = '0'; $('#wText').textContent = ''; $('#wLeft').textContent = ''; $('#stop').textContent = T('Zatrzymaj'); $('#stop').disabled = false; $('#openImage').disabled = $('#loadSession').disabled = $('#refresh').disabled = true; show('Work'); try { return await run; } finally { busy = false; $('#openImage').disabled = $('#loadSession').disabled = $('#refresh').disabled = false; } }
  api.onProgress((p) => {
    if (view !== 'Work') return; const now = Date.now();
    if (p.stage !== stage || !t0) { stage = p.stage; t0 = now; p0 = p.p; $('#wTitle').textContent = T(WORK[stage]); $('#wLeft').textContent = ''; }
    $('#wBar').style.width = Math.min(100, p.p * 100).toFixed(1) + '%';
    $('#wText').textContent = stage === 'save' ? p.name : stage === 'image' ? (p.found ? T('Trudne miejsca na dysku: {0}', num(p.found, 0)) : '') : T('Znaleziono: {0}', num(p.found, 0));
    if (!stopping && now - t0 > 8000 && p.p - p0 > 0.002) $('#wLeft').textContent = T('Zostało około {0}', time((now - t0) / 1000 * (1 - p.p) / (p.p - p0)));
  });
  $('#stop').onclick = () => { stopping = true; $('#stop').disabled = true; $('#stop').textContent = T('Zatrzymuję…'); $('#wLeft').textContent = ''; api.stop(); };

  async function scan(o) {
    const r = await work(o.deep && o.resume ? 'content' : 'names', api.scan(o));
    if (r.error) { show(o.resume ? 'Results' : 'Start'); redraw(); await tell(T('Nie udało się'), why(r.error)); return; }
    if (!r.ok) { show('Start'); redraw(); return; } unsaved = r.ok.count > 0; results(r.ok, true);
  }
  async function copy() {
    const r = await work('image', api.makeImage(sel)); show('Start'); if (r.error) { redraw(); await tell(T('Nie udało się'), r.error === 'ENOSPC' ? T('Za mało wolnego miejsca. Kopia zajmie {0}.', size(cur() ? cur().size : 0)) : why(r.error)); return; }
    if (!r.ok || r.ok.cancelled) { redraw(); return; } take(r.ok);
    const go = await ask(T('Kopia dysku jest gotowa'), r.ok.file + (r.ok.badBytes ? '\n' + T('Nie udało się odczytać: {0}', size(r.ok.badBytes)) : ''), [[T('Szukaj w kopii'), 1, true], ['OK', 0]]); if (go) sel = r.ok.id; redraw();
  }

  // ───────── wyniki ─────────
  const KIND = { '': 'Wszystkie', image: 'Zdjęcia', video: 'Filmy', audio: 'Muzyka', doc: 'Dokumenty', archive: 'Archiwa', other: 'Inne' }, Q = { good: 'dobre', unknown: 'niepewne', partial: 'częściowe', bad: 'zniszczony' };
  const RH = 30, PAGE = 200; let sum = null, f = { text: '', kind: '', hideBad: true, sort: 'path', dir: 1 }, total = 0, pages = new Map(), gen = 0, at = -1, dest = null, picked = { selected: 0, bytes: 0 };
  async function results(s, fresh) {
    sum = s; if (fresh) { f = { text: '', kind: '', hideBad: true, sort: 'path', dir: 1 }; $('#text').value = ''; $('#hideBad').checked = true; }
    show('Results'); kinds();
    const more = $('#more'); more.hidden = !(s.canResume || !s.deep); more.textContent = T(s.canResume ? 'Wznów szukanie' : 'Szukaj głębiej');
    const n = []; if (s.cancelled) n.push(T('Szukanie zatrzymane. To jest lista plików znalezionych do tej pory.')); if (s.source.locked) n.push(T('Pominięto partycje zaszyfrowane BitLockerem. Odblokuj je w Windows i wybierz ich literę.')); if (s.source.bad) n.push(T('Nie udało się odczytać: {0}', size(s.source.bad)));
    $('#info').textContent = n.join(' '); $('#info').hidden = !n.length; head(); at = -1; side(null); await load(true); showDest(true);
  }
  function kinds() { // liczby zgadzają się z listą, także gdy zniszczone są ukryte
    const c = f.hideBad ? sum.left : sum.kinds; if (f.kind && !c[f.kind]) f.kind = ''; const n = Object.values(c).reduce((a, x) => a + x, 0);
    $('#kinds').innerHTML = Object.keys(KIND).filter((k) => !k || c[k]).map((k) => `<button data-k="${k}" aria-pressed="${k === f.kind}">${esc(T(KIND[k]))} ${num(k ? c[k] : n, 0)}</button>`).join('');
  }
  function head() {
    $('#thead').innerHTML = `<input type="checkbox" id="allBox" title="${esc(T('Zaznacz wszystkie'))}" aria-label="${esc(T('Zaznacz wszystkie'))}">` + [['name', 'Nazwa'], ['path', 'Folder'], ['size', 'Rozmiar', 'n'], ['mtime', 'Data', 'n'], ['q', 'Szanse']].map(([k, t, c]) => `<button data-s="${k}" class="${c || ''}">${esc(T(t))}${f.sort === k && k !== 'path' ? (f.dir > 0 ? ' ▲' : ' ▼') : ''}</button>`).join('');
  }
  async function load(top) {
    const g = ++gen; pages = new Map(); const r = await api.query({ ...f, offset: 0, limit: PAGE }); if (g !== gen) return; if (r.error) { await tell(T('Nie udało się'), why(r.error)); return; }
    total = r.ok.total; pages.set(0, r.ok.rows); setPicked(r.ok); $('#rows').style.height = total * RH + 'px'; if (top) { $('#scroll').scrollTop = 0; at = -1; }
    $('#none').hidden = total > 0; $('#none').textContent = total ? '' : sum.count ? T('Żaden plik nie pasuje do filtrów.') : T(sum.deep ? 'Nic nie znaleziono.' : 'Nic nie znaleziono. Spróbuj głębokiego szukania.'); draw();
  }
  const row = (i) => { const p = pages.get(Math.floor(i / PAGE)); return Array.isArray(p) ? p[i % PAGE] : null; };
  function draw() {
    const sc = $('#scroll'), a = Math.max(0, Math.floor(sc.scrollTop / RH) - 5), z = Math.min(total, Math.ceil((sc.scrollTop + sc.clientHeight) / RH) + 5); let h = '';
    for (let p = Math.floor(a / PAGE); p * PAGE < z; p++) if (!pages.has(p)) { pages.set(p, 0); const g = gen; api.query({ ...f, offset: p * PAGE, limit: PAGE }).then((r) => { if (g === gen && r.ok) { pages.set(p, r.ok.rows); draw(); } }); }
    for (let i = a; i < z; i++) { const r = row(i); h += r ? `<div class="row${i === at ? ' cur' : ''}" data-i="${i}" role="option" aria-selected="${r.sel}"><input type="checkbox" tabindex="-1" aria-label="${esc(r.name)}"${r.sel ? ' checked' : ''}><span title="${esc(r.name)}">${esc(r.name)}</span><span class="d" title="${esc(r.dir)}">${esc(r.src === 'content' ? T('znaleziony po zawartości') : r.dir)}</span><span class="n">${size(r.size)}</span><span class="n">${date(r.mtime)}</span><span class="q ${r.q}">${esc(T(Q[r.q]))}</span></div>` : `<div class="row" data-i="${i}"></div>`; }
    $('#rows').innerHTML = h; let i = a; for (const e of $('#rows').children) e.style.top = i++ * RH + 'px';
  }
  function setPicked(p) { picked = { selected: p.selected, bytes: p.bytes }; $('#picked').textContent = T('Zaznaczono: {0}', num(p.selected, 0)) + (p.selected ? ' · ' + size(p.bytes) : ''); const b = $('#allBox'); if (b) { b.checked = p.here > 0 && p.here >= total; b.indeterminate = p.here > 0 && p.here < total; } canGo(); }
  async function toggle(i) { const r = row(i); if (!r) return; r.sel = !r.sel; draw(); const x = await api.select({ ids: [r.id], on: r.sel }); if (x.ok) setPicked(x.ok); }
  let pv = 0;
  async function side(r) {
    const n = ++pv, el = $('#side'); if (!r) { el.innerHTML = `<p class="d">${esc(T('Kliknij plik, żeby zobaczyć podgląd i szczegóły.'))}</p>`; return; }
    const say = { good: 'Plik wygląda na cały.', unknown: 'Nie da się ocenić, czy plik jest cały.', partial: 'Część tego pliku może być zniszczona.', bad: 'Miejsce tego pliku zajęły już inne dane albo zostało wyczyszczone.' }[r.q];
    el.innerHTML = `<b>${esc(r.name)}</b><span class="d">${esc(r.dir)}</span><span>${size(r.size)}${r.mtime ? ' · ' + new Date(r.mtime).toLocaleString(lang) : ''}</span><span class="q ${r.q}">${esc(T(say))}</span>`;
    if (r.kind !== 'image') return; const x = await api.preview(r.id); if (n !== pv || !x.ok) return;
    const im = new Image(); im.alt = T('Podgląd'); im.onload = () => { if (n === pv) el.prepend(im); }; im.onerror = () => { if (n === pv) { const p = document.createElement('span'); p.className = 'd'; p.textContent = T('Nie da się pokazać podglądu tego pliku.'); el.append(p); } }; im.src = x.ok;
  }
  function go(i) { at = Math.max(0, Math.min(total - 1, i)); const sc = $('#scroll'), y = at * RH; if (y < sc.scrollTop) sc.scrollTop = y; else if (y + RH > sc.scrollTop + sc.clientHeight) sc.scrollTop = y + RH - sc.clientHeight; draw(); side(row(at)); }

  async function showDest(quiet, p = api.dest()) {
    $('#pickDest').textContent = T('Zmień folder'); $('#go').textContent = T('Odzyskaj zaznaczone'); const r = await p; if (r.error) { if (!quiet) await tell(T('Nie udało się'), why(r.error)); return; } dest = r.ok; canGo();
  }
  function canGo() {
    let w = !dest ? '' : dest.why ? why(dest.why) : ''; const little = dest && !w && dest.free != null && picked.bytes > dest.free; if (little) w = T('Za mało miejsca w tym folderze: wolne {0}.', size(dest.free));
    $('#destText').textContent = dest && dest.dir ? T('Zapisz w:') + ' ' + dest.dir : ''; $('#destText').title = dest ? dest.dir : ''; $('#destWhy').textContent = w; $('#destWhy').hidden = !w; $('#go').disabled = !picked.selected || !dest || !!dest.why || little;
  }
  async function recover() {
    const folders = {}; for (const k in KIND) if (k) folders[k] = T(KIND[k]);
    const r = await work('save', api.recover({ folders })); show('Results'); draw(); showDest(true); if (r.error) { await tell(T('Nie udało się'), why(r.error)); return; } if (!r.ok) return;
    const x = r.ok, bad = x.errors.length ? '\n\n' + T('Nie udało się zapisać: {0}', num(x.errors.length, 0)) + '\n' + x.errors.slice(0, 5).map((e) => e.name).join('\n') + (x.errors.length > 5 ? '\n…' : '') : '';
    const open = await ask(T('Zapisane pliki: {0} z {1}', num(x.ok, 0), num(x.total, 0)), x.dir + bad + '\n\n' + T('Sprawdź, czy pliki się otwierają, zanim zaczniesz znowu używać tego dysku.'), [[T('Otwórz folder'), 1, true], ['OK', 0]]); if (open) api.openDest();
  }
  async function saveSession() { const r = await call(api.save()); if (r) { unsaved = false; await tell(T('Zapisano')); } return r; }
  /** Wyjście z listy wyników; przy niezapisanych pyta. */
  async function leave() {
    if (unsaved) { const a = await ask(T('Porzucić wyniki szukania?'), T('Wyniki szukania nie są zapisane.'), [[T('Zapisz wyniki szukania'), 2, true], [T('Porzuć'), 1], [T('Anuluj'), 0]]); if (!a || (a === 2 && !(await saveSession()))) return false; }
    await api.reset(); unsaved = false; dest = null; show('Start'); redraw(); return true;
  }
  async function loadSession() {
    if (view === 'Results' && !(await leave())) return; const r = await call(api.load()); show('Start'); if (!r) return; sel = r.source.id; redraw(); unsaved = false; results(r, true);
  }

  // ───────── podpięcie ─────────
  $('#sources').onclick = (e) => { const b = e.target.closest('.src'); if (b) choose(b.dataset.id); };
  $('#refresh').onclick = refresh; $('#fast').onclick = () => scan({ id: sel }); $('#deep').onclick = () => scan({ id: sel, deep: true }); $('#copy').onclick = copy; $('#loadSession').onclick = loadSession; $('#saveSession').onclick = saveSession; $('#back').onclick = leave;
  $('#openImage').onclick = async () => { const r = await call(api.openImage()); if (!r) return; take(r); drawSources(); await choose(r.id); };
  $('#more').onclick = () => (sum.canResume ? scan({ resume: true, deep: true }) : scan({ id: sum.source.id, deep: true }));
  $('#kinds').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; f.kind = b.dataset.k; for (const x of $('#kinds').children) x.setAttribute('aria-pressed', x === b); load(true); };
  let tm; $('#text').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { f.text = $('#text').value; load(true); }, 200); }; $('#hideBad').onchange = () => { f.hideBad = $('#hideBad').checked; kinds(); load(true); };
  $('#thead').onclick = async (e) => {
    const b = e.target.closest('button'); if (b) { const k = b.dataset.s; f.dir = f.sort === k ? -f.dir : k === 'size' || k === 'mtime' ? -1 : 1; f.sort = k; head(); load(true); return; }
    if (e.target.id === 'allBox') { const x = await call(api.select({ all: { ...f }, on: e.target.checked })); if (x) load(false); }
  };
  $('#rows').onclick = (e) => { const r = e.target.closest('.row'); if (!r) return; const i = +r.dataset.i; if (e.target.tagName === 'INPUT') toggle(i); else go(i); $('#scroll').focus({ preventScroll: true }); };
  $('#rows').ondblclick = (e) => { const r = e.target.closest('.row'); if (r && e.target.tagName !== 'INPUT') toggle(+r.dataset.i); };
  $('#scroll').onscroll = () => requestAnimationFrame(draw); window.addEventListener('resize', () => { if (view === 'Results') draw(); });
  $('#scroll').onkeydown = (e) => { const n = Math.floor($('#scroll').clientHeight / RH) - 1, d = { ArrowDown: 1, ArrowUp: -1, PageDown: n, PageUp: -n, Home: -1e9, End: 1e9 }[e.key]; if (d && total) { e.preventDefault(); go(at + d); } else if (e.key === ' ' && at >= 0) { e.preventDefault(); toggle(at); } };
  $('#pickDest').onclick = () => showDest(false, api.pickDest()); $('#go').onclick = recover;
  api.onAskClose(async (running) => { const a = await ask(T('Zamknąć program?'), T(running ? 'Program jeszcze pracuje.' : 'Wyniki szukania nie są zapisane.'), [[T('Zamknij program'), 1], [T('Anuluj'), 0, true]]); api.close(!!a); });
  // instrukcja „Jak to działa” (wspólna dla programów: pakersoft.com/pomoc); otwiera się na temacie, który pasuje do wybranego dysku
  $('#howTo').onclick = () => {
    const s = cur(), g = !s || view !== 'Start' ? 0 : s.hurt ? 2 : s.type === 'volume' && !s.fs ? 1 : s.media === 'SSD' ? 4 : 0, name = T('Jak to działa'), d = document.createElement('div');
    d.className = 'guide'; d.dataset.notr = ''; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', name); d.innerHTML = '<div class="gbox"><div class="ghead"><b></b><button type="button" class="gx">×</button></div></div>';
    d.querySelector('b').textContent = name; const x = d.querySelector('.gx'), f = document.createElement(navigator.onLine ? 'iframe' : 'p'); x.title = x.ariaLabel = T('Zamknij'); f.title = name;
    if (navigator.onLine) f.src = `https://pakersoft.com/pomoc/?app=file-recovery&embed=1&g=${g}&lang=${lang}&theme=${document.documentElement.dataset.theme || 'light'}`; else f.textContent = T('Do obejrzenia instrukcji potrzebny jest internet.');
    const close = () => { d.remove(); document.removeEventListener('keydown', key); $('#howTo').focus(); }, key = (e) => { if (e.key === 'Escape') close(); };
    d.firstChild.append(f); document.addEventListener('keydown', key); d.onclick = (e) => { if (e.target === d || e.target === x) close(); }; document.body.append(d); x.focus();
  };
  redraw(); refresh();
})();
