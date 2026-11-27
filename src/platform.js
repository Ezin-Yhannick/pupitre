// Tout ce qui diffère entre la version bureau (Tauri) et la version navigateur.
// Le reste du code n'appelle que ces fonctions.

export const isTauri = typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;

let T = null;
async function tauri() {
  if (!T) {
    const [core, event, win, webview, dialog] = await Promise.all([
      import('@tauri-apps/api/core'),
      import('@tauri-apps/api/event'),
      import('@tauri-apps/api/window'),
      import('@tauri-apps/api/webview'),
      import('@tauri-apps/plugin-dialog'),
    ]);
    T = { core, event, win, webview, dialog };
  }
  return T;
}

const baseName = p => p.split(/[\\/]/).pop();
const isPdfName = n => /\.pdf$/i.test(n || '');

/* ---------- Messages entre la vue présentateur et l'écran public ---------- */
// Canaux : 'to-public' et 'to-presenter'.
const chan = !isTauri && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pupitre') : null;

export async function send(dir, msg) {
  if (isTauri) return (await tauri()).event.emit(dir, msg);
  chan?.postMessage({ dir, msg });
}

export async function on(dir, cb) {
  if (isTauri) return (await tauri()).event.listen(dir, e => cb(e.payload));
  chan?.addEventListener('message', e => { if (e.data?.dir === dir) cb(e.data.msg); });
}

/* ---------- Fichiers ---------- */
// Une « source » PDF : { name, path } (bureau) ou { name, file } / { name, data } (navigateur).

export async function pickPdf() {
  if (isTauri) {
    const { dialog } = await tauri();
    const path = await dialog.open({ multiple: false, directory: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    return path ? { name: baseName(path), path } : null;
  }
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.onchange = () => resolve(input.files[0] ? { name: input.files[0].name, file: input.files[0] } : null);
    input.click();
  });
}

export async function readSource(src) {
  if (src.data) return new Uint8Array(src.data);
  if (src.file) return new Uint8Array(await src.file.arrayBuffer());
  if (src.path) {
    const { core } = await tauri();
    const buf = await core.invoke('read_pdf', { path: src.path });
    return new Uint8Array(buf);
  }
  throw new Error('Source PDF inconnue');
}

/**
 * Prévient quand l'utilisateur apporte un PDF par glisser-déposer,
 * par « Ouvrir avec » ou en ligne de commande.
 * hover(true/false) sert à l'effet visuel pendant le glisser.
 */
export async function watchIncomingFiles(onFile, hover = () => {}) {
  if (isTauri) {
    const { core, event, webview } = await tauri();
    const pending = await core.invoke('take_pending_file');
    if (pending) onFile({ name: baseName(pending), path: pending });
    await event.listen('open-file', e => onFile({ name: baseName(e.payload), path: e.payload }));
    await webview.getCurrentWebview().onDragDropEvent(e => {
      const p = e.payload;
      if (p.type === 'enter' || p.type === 'over') hover(true);
      else if (p.type === 'leave') hover(false);
      else if (p.type === 'drop') {
        hover(false);
        const path = (p.paths || []).find(isPdfName);
        if (path) onFile({ name: baseName(path), path });
      }
    });
    return;
  }
  window.addEventListener('dragover', e => { e.preventDefault(); hover(true); });
  window.addEventListener('dragleave', () => hover(false));
  window.addEventListener('drop', e => {
    e.preventDefault();
    hover(false);
    const f = e.dataTransfer.files[0];
    if (f) onFile({ name: f.name, file: f });
  });
}

/* ---------- Fenêtres ---------- */

let popup = null;

/**
 * Ouvre l'écran public. Renvoie { ok, screen, message }.
 * Bureau : vraie fenêtre, placée en plein écran sur l'autre moniteur s'il y en a un.
 */
export async function openPublicWindow() {
  if (isTauri) {
    const { core } = await tauri();
    const screen = await core.invoke('open_public');
    return { ok: true, screen };
  }
  if (popup && !popup.closed) { popup.focus(); return { ok: true, screen: '' }; }
  popup = window.open('public.html', 'pupitre_public', 'popup=yes,width=1024,height=600');
  if (!popup) return { ok: false, message: 'Le navigateur a bloqué la fenêtre : autorise les pop-ups pour ce site.' };
  let screen = '';
  try {
    if ('getScreenDetails' in window) {
      const sd = await window.getScreenDetails();
      const other = sd.screens.find(s => s !== sd.currentScreen);
      if (other) {
        popup.moveTo(other.availLeft, other.availTop);
        popup.resizeTo(other.availWidth, other.availHeight);
        screen = other.label || 'écran 2';
      }
    }
  } catch { /* placement manuel */ }
  return { ok: true, screen };
}

/** Pour la version navigateur : la fenêtre publique a-t-elle été fermée ? */
export function popupClosed() {
  return !isTauri && (!popup || popup.closed);
}

export async function toggleFullscreen() {
  if (isTauri) {
    const { win } = await tauri();
    const w = win.getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
    return;
  }
  if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.().catch(() => {});
  else await document.exitFullscreen?.();
}

export async function exitFullscreen() {
  if (isTauri) {
    const { win } = await tauri();
    await win.getCurrentWindow().setFullscreen(false);
    return;
  }
  if (document.fullscreenElement) await document.exitFullscreen?.();
}

export async function setTitle(title) {
  document.title = title;
  if (isTauri) {
    const { win } = await tauri();
    await win.getCurrentWindow().setTitle(title).catch(() => {});
  }
}
