// Vue présentateur : diapo en cours, suivante, notes, chrono.
import './styles.css';
import { openPdf, Renderer, R } from './render.js';
import {
  isTauri, send, on, pickPdf, readSource, watchIncomingFiles,
  openPublicWindow, popupClosed, toggleFullscreen, setTitle,
} from './platform.js';

const $ = s => document.querySelector(s);

/* ---------- État ---------- */
let renderer = null;
let fileName = '';
let numPages = 0;
let publicSrc = null; // ce qu'on envoie à l'écran public pour qu'il ouvre le même PDF
let docId = 0;
let store = {};
let publicOpen = false;
const state = { mode: 'none', tags: [], slides: [], idx: 0, blank: null, zoom: 1 };

const MODE_LABEL = {
  none: 'pas de notes', right: 'notes à droite', left: 'notes à gauche',
  bottom: 'notes en bas', top: 'notes en haut', next: 'notes sur la page suivante',
};
const OPPOSITE = { right: 'left', left: 'right', bottom: 'top', top: 'bottom' };

const status = msg => { $('#status').textContent = msg || ''; };

/* ---------- Mémoire par fichier ---------- */
const storeKey = () => `pupitre:${fileName}:${numPages}`;
function loadStore() { try { return JSON.parse(localStorage.getItem(storeKey())) || {}; } catch { return {}; } }
function saveStore() { try { localStorage.setItem(storeKey(), JSON.stringify(store)); } catch { /* plein ou interdit */ } }

/* ---------- Chargement ---------- */
let loadingTok = 0;
async function loadSource(src) {
  if (!src) return;
  if (!/\.pdf$/i.test(src.name)) { $('#loadErr').textContent = 'Ce fichier n\'est pas un PDF.'; return; }
  const tok = ++loadingTok;
  try {
    $('#loadErr').textContent = 'Ouverture…';
    if (!$('#app').hidden) status('Ouverture de ' + src.name + '…');
    const bytes = await readSource(src);
    const r = await new Renderer(await openPdf(bytes)).init();
    if (tok !== loadingTok) { r.destroy(); return; }
    renderer?.destroy();
    renderer = r;
    fileName = src.name;
    numPages = r.numPages;
    docId++;
    publicSrc = src.path ? { name: src.name, path: src.path } : { name: src.name, data: bytes };
    store = loadStore();
    state.zoom = store.zoom || 1;
    $('#welcome').hidden = true;
    $('#app').hidden = false;
    $('#loadErr').textContent = '';
    $('#fname').textContent = fileName;
    setTitle(fileName + ' — Pupitre');

    let mode = store.mode, tags = store.tags, msg;
    if (!mode) {
      status('Analyse du PDF…');
      const d = await autoDetect();
      mode = d.mode;
      tags = d.tags;
      msg = 'Mode détecté : ' + MODE_LABEL[mode] + '. Tu peux le changer en haut.';
    } else {
      msg = 'Mode : ' + MODE_LABEL[mode] + ' (réglage mémorisé pour ce PDF).';
    }
    state.tags = tags && tags.length === numPages ? tags : [];
    state.idx = 0;
    state.blank = null;
    if (publicOpen) sendLoad();
    await setMode(mode, 1);
    status(msg);
  } catch (e) {
    console.error(e);
    $('#loadErr').textContent = 'Impossible d\'ouvrir ce PDF : ' + (e.message || e);
    status('Impossible d\'ouvrir ce PDF : ' + (e.message || e));
  }
}

/* ---------- Détection automatique ---------- */
async function detectTags(limit = Infinity) {
  const flags = [];
  for (let i = 1; i <= Math.min(numPages, limit); i++) flags.push(await renderer.isBeamerNotePage(i));
  return flags;
}
const alternateTags = () => Array.from({ length: numPages }, (_, i) => (i % 2 ? 'note' : 'slide'));

async function autoDetect() {
  const { w, h } = renderer.sizes[0];
  if (w / h > 2.05) return { mode: 'right' };
  if (h / w > 0.95) return { mode: 'bottom' };
  if (numPages < 2) return { mode: 'none' };
  const first = await detectTags(30);
  if (!first.some(Boolean)) return { mode: 'none' };
  const all = numPages > 30 ? await detectTags() : first;
  return { mode: 'next', tags: all.map(f => (f ? 'note' : 'slide')) };
}

async function autoTags() {
  status('Recherche des pages de notes…');
  const flags = await detectTags();
  if (flags.some(Boolean)) {
    status('Pages de notes Beamer reconnues automatiquement.');
    return flags.map(f => (f ? 'note' : 'slide'));
  }
  status('Pas de pages de notes Beamer reconnues : une page sur deux est considérée comme une note. Corrige avec « Trier diapos / notes » si besoin.');
  return alternateTags();
}

/* ---------- Liste des diapos ---------- */
function buildSlides() {
  const S = [];
  const m = state.mode;
  if (m === 'next') {
    let cur = null;
    for (let p = 1; p <= numPages; p++) {
      if (state.tags[p - 1] !== 'note') { cur = { page: p, region: R.full, notes: [] }; S.push(cur); }
      else if (cur) cur.notes.push({ page: p, region: R.full });
    }
  } else {
    for (let p = 1; p <= numPages; p++) {
      if (m === 'none') S.push({ page: p, region: R.full, notes: [] });
      else S.push({ page: p, region: R[OPPOSITE[m]], notes: [{ page: p, region: R[m] }] });
    }
  }
  if (!S.length) for (let p = 1; p <= numPages; p++) S.push({ page: p, region: R.full, notes: [] });
  state.slides = S;
}

async function setMode(m, keepPage) {
  const curPage = keepPage || state.slides[state.idx]?.page || 1;
  if (m === 'next' && state.tags.length !== numPages) state.tags = await autoTags();
  state.mode = m;
  $('#mode').value = m;
  $('#btnSort').hidden = m !== 'next';
  store.mode = m;
  store.tags = state.tags;
  saveStore();
  buildSlides();
  let i = 0;
  state.slides.forEach((s, k) => { if (s.page <= curPage) i = k; });
  state.idx = i;
  update();
}

/* ---------- Affichage ---------- */
const boxOf = el => [el.clientWidth - 12, el.clientHeight - 12];

function renderNotes(slide) {
  const box = $('#notesBox');
  box.querySelectorAll('canvas').forEach(c => c.remove());
  $('#noNotes').hidden = slide.notes.length > 0;
  const w = (box.clientWidth - 18) * state.zoom;
  for (const n of slide.notes) {
    const c = document.createElement('canvas');
    box.appendChild(c);
    renderer.drawFit(c, w, 1e6, n.page, n.region);
  }
}

function update() {
  if (!renderer || !state.slides.length) return;
  const s = state.slides[state.idx];
  const nx = state.slides[state.idx + 1];
  renderer.drawFit($('#cur'), ...boxOf($('#curStage')), s.page, s.region);
  if (nx) {
    $('#next').hidden = false;
    $('#endMsg').hidden = true;
    renderer.drawFit($('#next'), ...boxOf($('#nextStage')), nx.page, nx.region);
  } else {
    $('#next').hidden = true;
    $('#endMsg').hidden = false;
  }
  renderNotes(s);
  $('#myNotes').value = (store.myNotes || {})[s.page] || '';
  $('#counter').textContent = `${state.idx + 1} / ${state.slides.length}`;
  $('#counter').title = `Page ${s.page} du PDF`;
  $('#blankBadge').hidden = !state.blank;
  $('#blankBadge').textContent = state.blank === 'white' ? 'Écran public en blanc' : 'Écran public en noir';
  $('#btnBlank').classList.toggle('on', !!state.blank);
  sendShow();
  clearTimeout(update._pf);
  update._pf = setTimeout(prefetch, 120);
}

function prefetch() {
  const [bw, bh] = boxOf($('#curStage'));
  for (const j of [state.idx + 1, state.idx + 2, state.idx - 1]) {
    const s = state.slides[j];
    if (s) renderer.prefetch(s.page, s.region, bw, bh);
  }
}

/* ---------- Écran public ---------- */
function sendLoad() {
  if (publicSrc) send('to-public', { t: 'load', id: docId, src: publicSrc });
}
function sendShow() {
  if (!publicOpen || !state.slides.length) return;
  const s = state.slides[state.idx];
  const pre = [state.idx + 1, state.idx + 2, state.idx - 1]
    .map(j => state.slides[j]).filter(Boolean).map(x => ({ page: x.page, region: x.region }));
  send('to-public', { t: 'show', id: docId, page: s.page, region: s.region, blank: state.blank, prefetch: pre });
}
function setPublicOpen(v) {
  publicOpen = v;
  $('#btnPublic').textContent = v ? 'Écran public ouvert' : 'Ouvrir l\'écran public';
  $('#btnPublic').classList.toggle('primary', !v);
}

on('to-presenter', msg => {
  if (msg.t === 'hello') { setPublicOpen(true); sendLoad(); sendShow(); }
  else if (msg.t === 'bye') setPublicOpen(false);
  else if (msg.t === 'key') handleKey(msg.key);
});
if (!isTauri) setInterval(() => { if (publicOpen && popupClosed()) setPublicOpen(false); }, 1500);

async function openPublic() {
  try {
    const r = await openPublicWindow();
    if (!r.ok) { status(r.message); return; }
    timerStart();
    if (r.screen) status(`Écran public affiché sur « ${r.screen} ».`);
    else if (isTauri) status('Un seul écran détecté : branche le projecteur et passe l\'affichage en mode « Étendre », puis rouvre l\'écran public.');
    else status('Écran public ouvert. Glisse-le sur le projecteur si besoin, puis double-clique dedans pour le plein écran.');
  } catch (e) {
    status('Impossible d\'ouvrir l\'écran public : ' + (e.message || e));
  }
}

/* ---------- Navigation et clavier ---------- */
function go(i) {
  if (!state.slides.length) return;
  i = Math.max(0, Math.min(state.slides.length - 1, i));
  if (i !== state.idx) timerStart();
  state.idx = i;
  state.blank = null;
  update();
}
function toggleBlank(kind) { state.blank = state.blank === kind ? null : kind; update(); }

let digits = '';
/** Renvoie true si la touche a été utilisée. */
function handleKey(k) {
  const openModal = document.querySelector('.modal:not([hidden])');
  if (k === 'Escape') { if (openModal) openModal.hidden = true; digits = ''; return false; }
  if (!renderer) return false;
  if (/^[0-9]$/.test(k)) { digits += k; status('Aller à la diapo ' + digits + ' … (Entrée)'); return true; }
  if (k === 'Enter' && digits) { go(parseInt(digits, 10) - 1); digits = ''; status(''); return true; }
  switch (k) {
    case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'Enter': case 'n': case 'N': go(state.idx + 1); break;
    case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace': case 'p': case 'P': go(state.idx - 1); break;
    case 'Home': go(0); break;
    case 'End': go(state.slides.length - 1); break;
    case 'b': case 'B': case '.': toggleBlank('black'); break;
    case 'w': case 'W': case ',': toggleBlank('white'); break;
    case 'g': case 'G': if (openModal?.id === 'overview') openModal.hidden = true; else openOverview(); break;
    case 't': case 'T': timerReset(); break;
    case 'h': case 'H': case '?': $('#help').hidden = !$('#help').hidden; break;
    case 'F5': openPublic(); break;
    default: return false;
  }
  return true;
}

document.addEventListener('keydown', e => {
  if (e.target.closest?.('textarea,input,select')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'f' || e.key === 'F') { if (renderer) { toggleFullscreen(); e.preventDefault(); } return; }
  if (handleKey(e.key)) e.preventDefault();
});

/* ---------- Chrono ---------- */
const timer = { start: 0, acc: 0, running: false, started: false };
function timerStart() { if (timer.started) return; timer.started = timer.running = true; timer.start = Date.now(); }
function timerToggle() {
  if (!timer.started) return timerStart();
  if (timer.running) { timer.acc += Date.now() - timer.start; timer.running = false; }
  else { timer.start = Date.now(); timer.running = true; }
}
function timerReset() { timer.acc = 0; timer.start = Date.now(); timer.running = false; timer.started = false; tick(); }
const pad = n => String(n).padStart(2, '0');
function tick() {
  const ms = timer.acc + (timer.running ? Date.now() - timer.start : 0);
  const s = Math.floor(ms / 1000);
  $('#timer').textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  $('#timer').classList.toggle('paused', timer.started && !timer.running);
  const d = new Date();
  $('#clock').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
setInterval(tick, 250);
tick();

/* ---------- Vue d'ensemble et tri des pages ---------- */
function lazyThumbs(grid) {
  const io = new IntersectionObserver(ents => {
    for (const en of ents) if (en.isIntersecting) { io.unobserve(en.target); en.target._draw(); }
  }, { root: grid, rootMargin: '300px' });
  grid.querySelectorAll('.thumb').forEach(t => io.observe(t));
}
function makeThumb(page, r) {
  const t = document.createElement('div');
  t.className = 'thumb';
  const box = document.createElement('div');
  box.className = 'tbox';
  const c = document.createElement('canvas');
  box.appendChild(c);
  const cap = document.createElement('div');
  cap.className = 'cap';
  t.append(box, cap);
  t._draw = () => renderer.drawFit(c, 210, 150, page, r);
  return t;
}
function openOverview() {
  const g = $('#ovGrid');
  g.innerHTML = '';
  state.slides.forEach((s, i) => {
    const t = makeThumb(s.page, s.region);
    t.querySelector('.cap').textContent = String(i + 1);
    if (i === state.idx) t.classList.add('cur');
    t.onclick = () => { $('#overview').hidden = true; go(i); };
    g.appendChild(t);
  });
  $('#overview').hidden = false;
  lazyThumbs(g);
  g.children[state.idx]?.scrollIntoView({ block: 'center' });
}

function openSorter() {
  const g = $('#sGrid');
  g.innerHTML = '';
  for (let p = 1; p <= numPages; p++) {
    const t = makeThumb(p, R.full);
    t._paint = () => {
      const note = state.tags[p - 1] === 'note';
      t.classList.toggle('isnote', note);
      const cap = t.querySelector('.cap');
      cap.innerHTML = '';
      const a = document.createElement('span');
      a.textContent = 'Page ' + p;
      const b = document.createElement('span');
      b.className = 'tag ' + (note ? 'note' : 'slide');
      b.textContent = note ? 'Note' : 'Diapo';
      cap.append(a, b);
    };
    t._paint();
    t.onclick = () => { state.tags[p - 1] = state.tags[p - 1] === 'note' ? 'slide' : 'note'; t._paint(); };
    g.appendChild(t);
  }
  $('#sorter').hidden = false;
  lazyThumbs(g);
}
const repaintSorter = () => $('#sGrid').querySelectorAll('.thumb').forEach(t => t._paint());
$('#sAuto').onclick = async () => { state.tags = await autoTags(); repaintSorter(); };
$('#sAlt').onclick = () => { state.tags = alternateTags(); repaintSorter(); };
$('#sAll').onclick = () => { state.tags = state.tags.map(() => 'slide'); repaintSorter(); };
let sorterWasOpen = false;
new MutationObserver(() => {
  const hidden = $('#sorter').hidden;
  if (hidden && sorterWasOpen) { sorterWasOpen = false; setMode('next'); }
  else if (!hidden) sorterWasOpen = true;
}).observe($('#sorter'), { attributes: true, attributeFilter: ['hidden'] });
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => { b.closest('.modal').hidden = true; }; });

/* ---------- Boutons ---------- */
const openDialog = async () => loadSource(await pickPdf());
$('#mode').onchange = e => setMode(e.target.value);
$('#btnSort').onclick = openSorter;
$('#btnOverview').onclick = openOverview;
$('#btnBlank').onclick = () => toggleBlank('black');
$('#btnPublic').onclick = openPublic;
$('#btnFS').onclick = () => toggleFullscreen();
$('#btnHelp').onclick = () => { $('#help').hidden = false; };
$('#btnOpen').onclick = openDialog;
$('#tPause').onclick = timerToggle;
$('#tReset').onclick = timerReset;
$('#zIn').onclick = () => { state.zoom = Math.min(3, +(state.zoom + 0.25).toFixed(2)); store.zoom = state.zoom; saveStore(); update(); };
$('#zOut').onclick = () => { state.zoom = Math.max(0.5, +(state.zoom - 0.25).toFixed(2)); store.zoom = state.zoom; saveStore(); update(); };
$('#myNotes').addEventListener('input', e => {
  const s = state.slides[state.idx];
  if (!s) return;
  store.myNotes = store.myNotes || {};
  if (e.target.value) store.myNotes[s.page] = e.target.value;
  else delete store.myNotes[s.page];
  saveStore();
});
$('#myNotes').addEventListener('keydown', e => { if (e.key === 'Escape') e.target.blur(); });

const drop = $('#drop');
drop.onclick = openDialog;
drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDialog(); } };
watchIncomingFiles(loadSource, over => drop.classList.toggle('over', over));

let rt;
new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(update, 80); }).observe($('main'));

// Accès pour les tests automatisés.
window.__pupitre = { state, loadSource, go, openPublic, get publicOpen() { return publicOpen; } };
