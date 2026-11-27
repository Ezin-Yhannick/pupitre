// Écran public : affiche uniquement la diapo, en plein écran sur le projecteur.
import './public.css';
import { openPdf, Renderer } from './render.js';
import { send, on, readSource, toggleFullscreen, exitFullscreen, isTauri } from './platform.js';

const canvas = document.getElementById('c');
const hint = document.getElementById('hint');
const wait = document.getElementById('wait');

let renderer = null;
let docId = null;
let loading = null;
let last = null;

function draw() {
  if (!last) return;
  if (last.blank) {
    canvas.style.visibility = 'hidden';
    document.body.style.background = last.blank === 'white' ? '#fff' : '#000';
    return;
  }
  document.body.style.background = '#000';
  if (!renderer || last.id !== docId) return;
  canvas.style.visibility = 'visible';
  wait.hidden = true;
  renderer.drawFit(canvas, window.innerWidth, window.innerHeight, last.page, last.region);
  for (const n of last.prefetch || []) renderer.prefetch(n.page, n.region, window.innerWidth, window.innerHeight);
}

async function load(msg) {
  if (msg.id === docId || loading === msg.id) return;
  loading = msg.id;
  try {
    const bytes = await readSource(msg.src);
    const doc = await openPdf(bytes);
    const r = await new Renderer(doc).init();
    if (loading !== msg.id) { r.destroy(); return; }
    renderer?.destroy();
    renderer = r;
    docId = msg.id;
    document.title = msg.src.name + ' — écran public';
    draw();
  } catch (e) {
    wait.hidden = false;
    wait.textContent = 'Impossible d\'ouvrir le PDF : ' + (e.message || e);
  } finally {
    if (loading === msg.id) loading = null;
  }
}

on('to-public', msg => {
  if (msg.t === 'load') load(msg);
  else if (msg.t === 'show') { last = msg; draw(); }
});
send('to-presenter', { t: 'hello' });
window.addEventListener('pagehide', () => send('to-presenter', { t: 'bye' }));

let rt;
window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(draw, 60); });

// Clavier : F et Échap gèrent le plein écran ici, le reste est envoyé au présentateur.
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); e.preventDefault(); return; }
  if (e.key === 'Escape') { exitFullscreen(); return; }
  send('to-presenter', { t: 'key', key: e.key });
  if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', ' ', 'PageUp', 'PageDown', 'Backspace', 'F5', 'Home', 'End'].includes(e.key)) e.preventDefault();
});
document.addEventListener('dblclick', () => toggleFullscreen());

// Curseur caché après 2 s d'inactivité, astuce masquée après 6 s.
let ct;
document.addEventListener('mousemove', () => {
  document.body.classList.remove('hidecur');
  clearTimeout(ct);
  ct = setTimeout(() => document.body.classList.add('hidecur'), 2000);
});
setTimeout(() => { hint.style.opacity = 0; }, isTauri ? 4000 : 6000);
document.addEventListener('fullscreenchange', () => { hint.style.opacity = 0; });
