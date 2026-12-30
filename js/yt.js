// Hele nummers via YouTube: zoeken met de Data API, afspelen met de officiële, zichtbare speler.
import store, { save } from './store.js';
import { country } from './api.js';

const API = 'https://www.googleapis.com/youtube/v3/';
const MONTH = 30 * 864e5;
let blockedUntil = 0;

export const enabled = () => !!store.ytKey;

async function call(path, params, key = store.ytKey) {
  const r = await fetch(`${API}${path}?${new URLSearchParams({ ...params, key })}`, { signal: AbortSignal.timeout(10000) });
  const d = await r.json().catch(() => ({}));
  if (r.ok) return d;
  const info = JSON.stringify(d.error || {});
  const e = new Error('YouTube ' + r.status);
  e.code = /quota|dailyLimit|rateLimit/i.test(info) ? 'quota'
    : /API_KEY_INVALID|API key not valid|keyInvalid/i.test(info) ? 'key'
    : /referer|referrer/i.test(info) ? 'site'
    : /accessNotConfigured|SERVICE_DISABLED|API_KEY_SERVICE_BLOCKED/i.test(info) ? 'api' : 'other';
  throw e;
}

export const errorText = {
  quota: 'De daglimiet van YouTube is bereikt. Tot morgen hoor je fragmenten.',
  key: 'Deze YouTube-sleutel klopt niet. Kopieer hem opnieuw uit Google Cloud.',
  site: `Deze sleutel is niet toegestaan voor ${location.origin}. Voeg dit adres toe bij de websitebeperkingen.`,
  api: 'YouTube Data API v3 staat nog niet aan voor deze sleutel. Net aangezet? Wacht dan enkele minuten.',
  other: 'YouTube is niet bereikbaar.',
};

export async function setKey(key) {
  if (key) await call('videos', { part: 'id', id: 'jNQXAC9IVRw' }, key);   // goedkope controle
  store.ytKey = key;
  blockedUntil = 0;
  save();
}

// Geeft mogelijke video's, beste eerst. Onthouden spaart de daglimiet.
export async function find(t) {
  store.yt ||= {};
  const hit = store.yt[t.id];
  if (hit && Date.now() - hit.at < MONTH) return hit.ids;
  if (Date.now() < blockedUntil) return [];
  let d;
  try {
    d = await call('search', {
      part: 'snippet', type: 'video', videoCategoryId: 10, videoEmbeddable: 'true', videoSyndicated: 'true',
      maxResults: 4, regionCode: country.toUpperCase(), q: `${t.artist} ${t.title}`,
    });
  } catch (e) {
    if (e.code && e.code !== 'other') blockedUntil = Date.now() + 36e5;   // niet bij elk nummer opnieuw proberen
    throw e;
  }
  const ids = (d.items || []).map(i => i.id?.videoId).filter(Boolean);
  for (const [k, v] of Object.entries(store.yt)) if (Date.now() - v.at >= MONTH) delete store.yt[k];
  store.yt[t.id] = { ids, at: Date.now() };
  save();
  return ids;
}

/* ---------- speler ---------- */
let ready, yt, handlers = {};
export const setHandlers = h => { handlers = h; };

function create() {
  return ready ||= new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('YouTube-speler laadt niet')), 12000);
    window.onYouTubeIframeAPIReady = () => {
      yt = new YT.Player('yt-player', {
        width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => { clearTimeout(timer); resolve(); },
          onStateChange: e => handlers.state?.(e.data),
          onError: e => handlers.error?.(e.data),
          onAutoplayBlocked: () => handlers.blocked?.(),
        },
      });
    };
    if (window.YT?.Player) return window.onYouTubeIframeAPIReady();
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { clearTimeout(timer); s.remove(); reject(new Error('YouTube-speler niet bereikbaar')); };
    document.head.append(s);
  }).catch(e => { ready = null; throw e; });
}
export const prepare = () => create();
export const start = (id, volume) => { yt.setVolume(volume * 100); yt.loadVideoById(id); };
export const play = () => yt?.playVideo?.();
export const pause = () => yt?.pauseVideo?.();
export const stop = () => yt?.stopVideo?.();
export const seek = s => yt?.seekTo?.(s, true);
export const volume = v => yt?.setVolume?.(v * 100);
export const position = () => yt?.getCurrentTime?.() || 0;
export const duration = () => yt?.getDuration?.() || 0;
