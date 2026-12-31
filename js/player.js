import { needsRefresh, freshUrl } from './api.js';
import * as yt from './yt.js';
import * as offline from './offline.js';
import store, { save, addRecent } from './store.js';

const audio = new Audio();
audio.preload = 'auto';
// iPhone: speel door met vergrendeld scherm en in stille modus.
if (navigator.audioSession) { try { navigator.audioSession.type = 'playback'; } catch { /* niet ondersteund */ } }
audio.volume = store.volume;

export const player = { queue: [], index: -1, shuffle: false, repeat: 'off' };
let source = 'audio';   // 'audio' of 'yt'
let ytState = -1, ytIds = [], loadToken = 0, startTimer;
const YT_PLAYING = 1, YT_BUFFERING = 3, YT_ENDED = 0;

// Eén kijk op wat er speelt, los van de bron.
export const media = {
  get source() { return source; },
  get paused() { return source === 'yt' ? ytState !== YT_PLAYING && ytState !== YT_BUFFERING : audio.paused; },
  get ended() { return source === 'yt' ? ytState === YT_ENDED : audio.ended; },
  get currentTime() { return source === 'yt' ? yt.position() : audio.currentTime; },
  set currentTime(s) { if (source === 'yt') yt.seek(s); else audio.currentTime = s; },
  get duration() { return source === 'yt' ? yt.duration() : audio.duration; },
};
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
  const token = ++loadToken;
  clearTimeout(startTimer);
  audio.pause();
  if (!t.full && yt.enabled()) loadVideo(t, token);
  else loadAudio(t, token);
  prepareNext();
  addRecent(t);
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist, album: t.album,
      artwork: t.art ? [{ src: t.art, sizes: '600x600' }] : [],
    });
  }
  emit('track', t);
}

function setSource(s) {
  if (source === 'yt') yt.stop();
  source = s;
  ytState = -1;
  emit('source', s);
  emit('state');
}

function loadAudio(t, token) {
  setSource('audio');
  if (offline.has(t.id)) {
    const go = u => { if (token === loadToken) { audio.src = u; play(); } };
    // Staat het klaar, dan meteen starten: wachten kan op een vergrendeld scherm misgaan.
    if (offline.readyUrl(t.id)) go(offline.readyUrl(t.id));
    else offline.url(t.id).then(go, () => go(t.url || 'data:audio/mpeg,'));
  } else if (needsRefresh(t)) {
    freshUrl(t).then(u => { t.url = u; }, () => {}).then(() => {
      if (token === loadToken) { audio.src = t.url; play(); }
    });
  } else {
    audio.src = t.url;
    play();
  }
}

function prepareNext() {
  const n = player.queue[player.index + 1] || (player.repeat === 'all' ? player.queue[0] : null);
  offline.keepOnly([current()?.id, n?.id]);
  if (n && offline.has(n.id)) offline.url(n.id).catch(() => {});
}

async function loadVideo(t, token) {
  setSource('yt');
  try {
    const [ids] = await Promise.all([yt.find(t), yt.prepare()]);
    if (token !== loadToken) return;
    ytIds = [...ids];
  } catch (e) {
    if (token !== loadToken) return;
    emit('notice', yt.errorText[e.code] || yt.errorText.other);
    ytIds = [];
  }
  nextVideo(t, token);
}

// Lukt een video niet, dan de volgende; is er geen meer, dan het fragment.
function nextVideo(t, token) {
  clearTimeout(startTimer);
  const id = ytIds.shift();
  if (!id) return loadAudio(t, token);
  yt.start(id, store.volume);
  startTimer = setTimeout(() => {
    if (token === loadToken && source === 'yt' && media.paused) emit('tap');
  }, 5000);
}

yt.setHandlers({
  state(s) {
    if (source !== 'yt') return;
    ytState = s;
    if (s === YT_PLAYING) { clearTimeout(startTimer); failures = 0; emit('playing'); }
    emit('state'); emit('time');
    if (s === YT_ENDED) next(true);
  },
  error() { if (source === 'yt') nextVideo(current(), loadToken); },
  blocked() { if (source === 'yt') { clearTimeout(startTimer); emit('tap'); } },
});
setInterval(() => { if (source === 'yt' && !media.paused) emit('time'); }, 500);

function play() {
  if (source === 'yt') return yt.play();
  // Fouten van de bron zelf lopen via het 'error'-event.
  audio.play().catch(e => { if (e.name === 'NotAllowedError') emit('state'); });
}

export function toggle() {
  if (!current()) return;
  if (media.paused) play();
  else if (source === 'yt') yt.pause();
  else audio.pause();
}

export function next(auto = false) {
  if (!current()) return;
  if (auto && player.repeat === 'one') { media.currentTime = 0; return play(); }
  if (player.index < player.queue.length - 1) load(player.index + 1);
  else if (player.repeat === 'all') load(0);
  else if (auto) emit('state');
}

export function prev() {
  if (!current()) return;
  if (media.currentTime > 3 || player.index === 0) media.currentTime = 0;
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
  prepareNext();
  emit('queue');
}

export function cycleRepeat() {
  player.repeat = { off: 'all', all: 'one', one: 'off' }[player.repeat];
  prepareNext();
  emit('queue');
}

export function enqueue(t, asNext) {
  t = { ...t };
  if (!current()) return playList([t]);
  player.queue.splice(asNext ? player.index + 1 : player.queue.length, 0, t);
  original.splice(asNext ? original.indexOf(current()) + 1 : original.length, 0, t);
  prepareNext();
  emit('queue');
}

export function setVolume(v) { audio.volume = store.volume = v; yt.volume(v); save(); }

audio.addEventListener('playing', () => { failures = 0; emit('state'); });
audio.addEventListener('play', () => emit('state'));
audio.addEventListener('pause', () => emit('state'));
audio.addEventListener('timeupdate', () => emit('time'));
audio.addEventListener('durationchange', () => emit('time'));
audio.addEventListener('ended', () => { if (source === 'audio') next(true); });
audio.addEventListener('error', () => {
  const t = current();
  if (!t || source !== 'audio') return;
  failures++;
  const more = failures < 3 && player.index < player.queue.length - 1;
  emit('fail', { track: t, more });
  if (more) load(player.index + 1); else emit('state');
});

if ('mediaSession' in navigator) {
  const h = {
    play: toggle, pause: toggle, nexttrack: () => next(), previoustrack: prev,
    seekto: d => { media.currentTime = d.seekTime; },
  };
  for (const [k, fn] of Object.entries(h)) {
    try { navigator.mediaSession.setActionHandler(k, fn); } catch { /* niet ondersteund */ }
  }
}
