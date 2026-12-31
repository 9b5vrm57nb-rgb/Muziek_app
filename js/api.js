// Bronnen: de Apple-catalogus (fragmenten van 30 s) met Deezer als reserve, en Audius (hele nummers).
const APPLE = 'https://itunes.apple.com';
const AUDIUS = 'https://api.audius.co/v1';
const APP = 'app_name=Groef';
const cache = new Map();

const region = (navigator.language.split('-')[1] || '').toLowerCase();
export const country = /^[a-z]{2}$/.test(region) ? region : 'be';

async function getJSON(url) {
  if (cache.has(url)) return cache.get(url);
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const data = await r.json();
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  cache.set(url, data);
  return data;
}

const https = u => (typeof u === 'string' && /^https?:\/\//.test(u) ? u.replace(/^http:/, 'https:') : '');
const bigArt = u => https(u).replace(/\/\d+x\d+bb(-\d+)?\./, '/600x600bb.');
const idFrom = href => (String(href || '').match(/\/(?:id)?(\d+)(?:\?|$)/) || [])[1] || '';

function fromApple(t) {
  return {
    id: 'ap:' + t.trackId, full: false,
    title: t.trackName, artist: t.artistName, artistId: String(t.artistId || ''),
    album: t.collectionName || '', albumId: String(t.collectionId || ''),
    art: bigArt(t.artworkUrl100), dur: 30,
    url: https(t.previewUrl), link: https(t.trackViewUrl),
  };
}

function fromChart(e) {
  const links = [].concat(e.link || []).map(l => l.attributes || {});
  const audio = links.find(l => /^audio/.test(l.type || ''));
  const page = links.find(l => l.rel === 'alternate');
  const col = e['im:collection'];
  return {
    id: 'ap:' + e.id.attributes['im:id'], full: false,
    title: e['im:name'].label, artist: e['im:artist'].label,
    artistId: idFrom(e['im:artist'].attributes?.href),
    album: col?.['im:name']?.label || '', albumId: idFrom(col?.link?.attributes?.href),
    art: bigArt(e['im:image']?.at(-1)?.label), dur: 30,
    url: https(audio?.href), link: https(page?.href),
  };
}

// Deezer stuurt geen CORS-headers, alleen JSONP.
let jsonpId = 0;
function deezer(path) {
  return new Promise((resolve, reject) => {
    const cb = '__dz' + jsonpId++, s = document.createElement('script');
    const done = (fn, v) => { clearTimeout(timer); s.remove(); window[cb] = () => {}; fn(v); };
    const timer = setTimeout(() => done(reject, new Error('Deezer reageert niet')), 12000);
    window[cb] = d => (d.error ? done(reject, new Error(d.error.message)) : done(resolve, d));
    s.onerror = () => done(reject, new Error('Deezer niet bereikbaar'));
    s.src = `https://api.deezer.com/${path}${path.includes('?') ? '&' : '?'}output=jsonp&callback=${cb}`;
    document.head.append(s);
  });
}

function fromDeezer(t, alb = t.album) {
  return {
    id: 'dz:' + t.id, full: false,
    title: t.title, artist: t.artist?.name || '', artistId: t.artist?.id ? 'dz' + t.artist.id : '',
    album: alb?.title || '', albumId: alb?.id ? 'dz' + alb.id : '',
    art: https(alb?.cover_big), dur: 30, url: https(t.preview), link: '',
  };
}

// Links naar Deezer-fragmenten verlopen; haal dan een verse op.
export function needsRefresh(t) {
  const exp = t.id.startsWith('dz:') && (t.url.match(/exp=(\d+)/) || [])[1];
  return !!exp && exp * 1000 < Date.now() + 30000;
}
export async function freshUrl(t) {
  return https((await deezer('track/' + encodeURIComponent(t.id.slice(3)))).preview);
}

// Alleen bewaren wat de artiest voor iedereen laat downloaden.
const maySave = t => !!(t.is_downloadable && !t.is_download_gated && t.access?.download !== false);

function fromAudius(t) {
  return {
    id: 'au:' + t.id, full: true,
    title: t.title, artist: t.user?.name || 'Onbekend', artistId: '',
    album: '', albumId: '',
    art: https(t.artwork?.['480x480'] || t.artwork?.['150x150']), dur: t.duration || 0,
    url: `${AUDIUS}/tracks/${encodeURIComponent(t.id)}/stream?${APP}`,
    canSave: maySave(t),
    link: t.permalink ? https('https://audius.co' + t.permalink) : '',
  };
}

const playable = t => t.url && t.title;
const audiusList = d => (d.data || [])
  .filter(t => !t.is_stream_gated && !t.is_delete && t.is_streamable !== false)
  .map(fromAudius);

export async function searchCatalog(q) {
  // Geen media=music: daarmee stuurt Apple iPhones door naar de Muziek-app.
  const p = new URLSearchParams({ term: q, entity: 'song', limit: 50, country });
  try {
    return (await getJSON(`${APPLE}/search?${p}`)).results.map(fromApple).filter(playable);
  } catch {
    // Apple begrenst het aantal zoekopdrachten per minuut.
    return (await deezer(`search?limit=50&q=${encodeURIComponent(q)}`)).data.map(t => fromDeezer(t)).filter(playable);
  }
}

export async function searchFull(q) {
  return audiusList(await getJSON(`${AUDIUS}/tracks/search?query=${encodeURIComponent(q)}&${APP}`)).slice(0, 40);
}

export async function chart() {
  const d = await getJSON(`${APPLE}/${country}/rss/topsongs/limit=50/json`);
  return [].concat(d.feed.entry || []).map(fromChart).filter(playable);
}

export async function trendingFull() {
  return audiusList(await getJSON(`${AUDIUS}/tracks/trending?${APP}`)).slice(0, 30);
}

export async function downloadInfo(id) {
  return maySave((await getJSON(`${AUDIUS}/tracks/${encodeURIComponent(id.slice(3))}?${APP}`)).data);
}

export async function saveable() {
  const all = await Promise.allSettled(['week', 'month', 'allTime'].map(p => getJSON(`${AUDIUS}/tracks/trending?time=${p}&${APP}`)));
  if (all.every(r => r.status === 'rejected')) throw new Error('Audius niet bereikbaar');
  const seen = new Set();
  return all.flatMap(r => (r.value ? audiusList(r.value) : [])).filter(t => t.canSave && !seen.has(t.id) && seen.add(t.id));
}

export async function album(id) {
  if (id.startsWith('dz')) {
    const a = await deezer('album/' + encodeURIComponent(id.slice(2)));
    return {
      title: a.title, artist: a.artist.name, artistId: 'dz' + a.artist.id,
      art: https(a.cover_big), year: (a.release_date || '').slice(0, 4),
      tracks: a.tracks.data.map(t => fromDeezer(t, a)).filter(playable),
    };
  }
  const { results } = await getJSON(`${APPLE}/lookup?id=${encodeURIComponent(id)}&entity=song&limit=200&country=${country}`);
  const a = results.find(r => r.wrapperType === 'collection');
  if (!a) throw new Error('Album niet gevonden');
  return {
    title: a.collectionName, artist: a.artistName, artistId: String(a.artistId || ''),
    art: bigArt(a.artworkUrl100), year: (a.releaseDate || '').slice(0, 4),
    tracks: results.filter(r => r.wrapperType === 'track').map(fromApple).filter(playable),
  };
}

export async function artist(id) {
  if (id.startsWith('dz')) {
    const path = 'artist/' + encodeURIComponent(id.slice(2));
    const [a, top, albums] = await Promise.all([deezer(path), deezer(path + '/top?limit=25'), deezer(path + '/albums?limit=50')]);
    return {
      name: a.name, tracks: top.data.map(t => fromDeezer(t)).filter(playable),
      albums: albums.data.map(c => ({ id: 'dz' + c.id, title: c.title, sub: (c.release_date || '').slice(0, 4), art: https(c.cover_big) })),
    };
  }
  const base = `${APPLE}/lookup?id=${encodeURIComponent(id)}&country=${country}`;
  const [songs, albums] = await Promise.all([
    getJSON(`${base}&entity=song&limit=25`), getJSON(`${base}&entity=album&limit=50`),
  ]);
  const a = songs.results.find(r => r.wrapperType === 'artist');
  if (!a) throw new Error('Artiest niet gevonden');
  return {
    name: a.artistName,
    tracks: songs.results.filter(r => r.wrapperType === 'track').map(fromApple).filter(playable),
    albums: albums.results.filter(r => r.wrapperType === 'collection')
      .sort((x, y) => (y.releaseDate || '').localeCompare(x.releaseDate || ''))
      .map(c => ({ id: String(c.collectionId), title: c.collectionName, sub: (c.releaseDate || '').slice(0, 4), art: bigArt(c.artworkUrl100) })),
  };
}
