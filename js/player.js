import { needsRefresh, freshUrl } from './api.js';
import store, { save, addRecent } from './store.js';

export const audio = new Audio();
audio.preload = 'auto';
audio.volume = store.volume;

export const player = { queue: [], index: -1, shuffle: false, repeat: 'off' };
let original = [];   // volgorde van voor het shuffelen
let failures = 0;    // stopt na enkele mislukte nummers op rij
const bus = new EventTarget();
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));
const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const current = () => player.queue[player.index];

function shuffled(a) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function playList(tracks, i = 0) {
  original = [...tracks];
  failures = 0;
  if (player.shuffle) {
    player.queue = [tracks[i], ...shuffled(tracks.filter((_, k) => k !== i))];
    load(0);
  } else {
    player.queue = [...tracks];
    load(i);
  }
}

export function load(i) {
  player.index = i;
  const t = current();
  if (needsRefresh(t)) {
    audio.pause();
    freshUrl(t).then(u => { t.url = u; }, () => {}).then(() => {
      if (current() === t) { audio.src = t.url; play(); }
    });
  } else {
    audio.src = t.url;
    play();
  }
  addRecent(t);
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist, album: t.album,
      artwork: t.art ? [{ src: t.art, sizes: '600x600' }] : [],
    });
  }
  emit('track', t);
}

function play() {
  // Fouten van de bron zelf lopen via het 'error'-event.
  audio.play().catch(e => { if (e.name === 'NotAllowedError') emit('state'); });
}

export function toggle() {
  if (!current()) return;
  audio.paused ? play() : audio.pause();
}

export function next(auto = false) {
  if (!current()) return;
  if (auto && player.repeat === 'one') { audio.currentTime = 0; return play(); }
  if (player.index < player.queue.length - 1) load(player.index + 1);
  else if (player.repeat === 'all') load(0);
  else if (auto) emit('state');
}

export function prev() {
  if (!current()) return;
  if (audio.currentTime > 3 || player.index === 0) audio.currentTime = 0;
  else load(player.index - 1);
}

export function toggleShuffle() {
  player.shuffle = !player.shuffle;
  const t = current();
  if (t) {
    if (player.shuffle) {
      player.queue = [t, ...shuffled(original.filter(x => x !== t))];
      player.index = 0;
    } else {
      player.queue = [...original];
      player.index = Math.max(0, original.indexOf(t));
    }
  }
  emit('queue');
}

export function cycleRepeat() {
  player.repeat = { off: 'all', all: 'one', one: 'off' }[player.repeat];
  emit('queue');
}

export function enqueue(t, asNext) {
  t = { ...t };
  if (!current()) return playList([t]);
  player.queue.splice(asNext ? player.index + 1 : player.queue.length, 0, t);
  original.splice(asNext ? original.indexOf(current()) + 1 : original.length, 0, t);
  emit('queue');
}

export function setVolume(v) { audio.volume = store.volume = v; save(); }

audio.addEventListener('playing', () => { failures = 0; emit('state'); });
audio.addEventListener('play', () => emit('state'));
audio.addEventListener('pause', () => emit('state'));
audio.addEventListener('timeupdate', () => emit('time'));
audio.addEventListener('durationchange', () => emit('time'));
audio.addEventListener('ended', () => next(true));
audio.addEventListener('error', () => {
  const t = current();
  if (!t) return;
  failures++;
  const more = failures < 3 && player.index < player.queue.length - 1;
  emit('fail', { track: t, more });
  if (more) load(player.index + 1); else emit('state');
});

if ('mediaSession' in navigator) {
  const h = {
    play: toggle, pause: toggle, nexttrack: () => next(), previoustrack: prev,
    seekto: d => { audio.currentTime = d.seekTime; },
  };
  for (const [k, fn] of Object.entries(h)) {
    try { navigator.mediaSession.setActionHandler(k, fn); } catch { /* niet ondersteund */ }
  }
}
