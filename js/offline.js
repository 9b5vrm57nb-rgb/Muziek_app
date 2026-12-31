// Muziek op dit toestel: eigen bestanden en Audius-nummers die de artiest laat downloaden.
// Audio staat in IndexedDB; de gegevens over de nummers staan in store.offline.
import store, { save, forget } from './store.js';
import { downloadInfo } from './api.js';

let dbp;
const db = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('groef', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('audio');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
}).catch(e => { dbp = null; throw e; });

async function tx(mode, fn) {
  const t = (await db()).transaction('audio', mode), req = fn(t.objectStore('audio'));
  return new Promise((ok, no) => {
    t.oncomplete = () => ok(req.result);
    t.onerror = t.onabort = () => no(t.error || req.error);
  });
}

export const has = id => store.offline.some(t => t.id === id);

/* Het huidige en volgende nummer staan klaar in het geheugen, zodat de overgang
   ook lukt terwijl het scherm vergrendeld is. */
const urls = new Map();
export const readyUrl = id => urls.get(id);
export async function url(id) {
  if (urls.has(id)) return urls.get(id);
  const blob = await tx('readonly', s => s.get(id));
  if (!blob) throw new Error('Bestand ontbreekt');
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  return urls.get(id);
}
export function keepOnly(ids) {
  for (const [id, u] of urls) if (!ids.includes(id)) { URL.revokeObjectURL(u); urls.delete(id); }
}

async function put(track, blob) {
  // Vraag de browser om deze opslag niet vanzelf op te ruimen.
  navigator.storage?.persist?.().catch(() => {});
  await tx('readwrite', s => s.put(blob, track.id));
  store.offline.unshift({ ...track, size: blob.size });
  if (!save()) {
    store.offline.shift();
    await tx('readwrite', s => s.delete(track.id));
    throw new DOMException('vol', 'QuotaExceededError');
  }
}

export async function remove(id) {
  await tx('readwrite', s => s.delete(id));
  store.offline = store.offline.filter(t => t.id !== id);
  if (id.startsWith('me:')) forget(id);   // zonder bestand is een eigen nummer onspeelbaar
  save();
}

const busy = new Set();
export async function download(t) {
  if (has(t.id) || busy.has(t.id)) return;
  busy.add(t.id);
  try {
    if (!(await downloadInfo(t.id))) throw Object.assign(new Error(), { code: 'forbidden' });
    const r = await fetch(t.url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    await put(t, blob.type.startsWith('audio/') ? blob : new Blob([blob], { type: 'audio/mpeg' }));
  } finally { busy.delete(t.id); }
}

/* ---------- eigen bestanden ---------- */
const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg' };
const ext = f => (f.name.match(/\.(\w+)$/) || [])[1]?.toLowerCase();

export async function importFiles(files, onProgress) {
  let added = 0, skipped = 0;
  const errors = [];
  for (const [i, f] of files.entries()) {
    onProgress(i + 1, files.length);
    const type = f.type.startsWith('audio/') ? f.type : TYPES[ext(f)];
    if (!type) { errors.push(f.name); continue; }
    const id = `me:${f.name}:${f.size}`;
    if (has(id)) { skipped++; continue; }
    try {
      const tag = await readTags(f).catch(() => ({}));
      const base = f.name.replace(/\.\w+$/, '');
      const [, a, b] = base.match(/^(.+?) - (.+)$/) || [];
      await put({
        id, full: true, title: tag.title || b || base, artist: tag.artist || a || 'Eigen bestand', artistId: '',
        album: tag.album || '', albumId: '', art: '', dur: await length(f), url: '', link: '',
      }, new Blob([f], { type }));
      added++;
    } catch (e) {
      if (e?.name === 'QuotaExceededError') throw Object.assign(e, { added });
      errors.push(f.name);
    }
  }
  return { added, skipped, errors };
}

function length(file) {
  return new Promise(ok => {
    const a = new Audio(), u = URL.createObjectURL(file);
    const done = v => { clearTimeout(timer); a.removeAttribute('src'); URL.revokeObjectURL(u); ok(v); };
    const timer = setTimeout(() => done(0), 3000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : 0);
    a.onerror = () => done(0);
    a.src = u;
  });
}

// Titel, artiest en album uit ID3v2.3 of 2.4 (mp3).
async function readTags(file) {
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (String.fromCharCode(...head.slice(0, 3)) !== 'ID3' || head[3] < 3 || head[3] > 4) return {};
  const sync = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
  const buf = new Uint8Array(await file.slice(10, 10 + sync(head, 6)).arrayBuffer());
  const view = new DataView(buf.buffer);
  let p = head[5] & 0x40 ? (head[3] === 4 ? sync(buf, 0) : view.getUint32(0) + 4) : 0;
  const want = { TIT2: 'title', TPE1: 'artist', TALB: 'album' }, out = {};
  while (p + 10 < buf.length && buf[p]) {
    const id = String.fromCharCode(...buf.slice(p, p + 4));
    const size = head[3] === 4 ? sync(buf, p + 4) : view.getUint32(p + 4);
    const body = buf.subarray(p + 11, p + 10 + size);
    if (want[id]) {
      const enc = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'][buf[p + 10]] || 'utf-8';
      out[want[id]] = new TextDecoder(enc).decode(body).split('\0')[0].trim();
    }
    p += 10 + size;
  }
  return out;
}
