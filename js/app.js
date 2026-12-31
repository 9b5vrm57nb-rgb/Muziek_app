import * as api from './api.js';
import store, * as lib from './store.js';
import * as P from './player.js';
import * as yt from './yt.js';
import * as offline from './offline.js';
const { player, media } = P;

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main'), sheet = $('#sheet'), now = $('#now');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ico = n => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const time = s => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
const img = u => (u ? `<img src="${esc(u)}" alt="" loading="lazy">` : ico('note'));
const small = u => String(u).replace('/600x600bb.', '/200x200bb.').replace('/480x480.', '/150x150.').replace('/500x500-', '/250x250-');

let lists = [];          // nummerlijsten op het huidige scherm; knoppen verwijzen ernaar
let renderToken = 0;
let sheetTrack = null, sheetList = null;

/* ---------- bouwstenen ---------- */
function register(tracks) { return lists.push(tracks) - 1; }

function rows(tracks, { ranked, listId } = {}) {
  const l = register(tracks);
  return `<ol class="rows">${tracks.map((t, i) => `
    <li class="row" data-id="${esc(t.id)}">
      <button class="row-play" data-act="play" data-l="${l}" data-i="${i}" aria-label="Speel ${esc(t.title)} van ${esc(t.artist)}">
        ${ranked ? `<span class="rank">${i + 1}</span>` : ''}
        <span class="thumb">${img(small(t.art))}</span>
        <span class="names"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span>
        <span class="len ${t.full ? 'full' : ''}">${offline.has(t.id) ? `<span class="saved">${ico('down-to')}<span class="sr">Op dit toestel</span></span>` : ''}${t.full ? (t.dur ? time(t.dur) : '') : yt.enabled() ? 'Video' : '30 sec'}</span>
      </button>
      ${likeBtn(t, l, i)}
      <button class="icon" data-act="menu" data-l="${l}" data-i="${i}" ${listId ? `data-list="${esc(listId)}"` : ''} aria-label="Meer opties voor ${esc(t.title)}">${ico('more')}</button>
    </li>`).join('')}</ol>`;
}

function likeBtn(t, l, i) {
  const y = lib.isLiked(t.id);
  return `<button class="icon like" data-act="like" data-l="${l}" data-i="${i}" data-like="${esc(t.id)}" aria-pressed="${y}" aria-label="Bewaar ${esc(t.title)}">${ico('heart')}</button>`;
}

function singles(tracks) {
  const l = register(tracks);
  return `<div class="shelf">${tracks.map((t, i) => `
    <button class="single" data-act="play" data-l="${l}" data-i="${i}" data-id="${esc(t.id)}" aria-label="Speel ${esc(t.title)} van ${esc(t.artist)}">
      <span class="sleeve"><span class="disc"></span><span class="cover">${img(t.art)}</span></span>
      <b>${esc(t.title)}</b><span>${esc(t.artist)}</span>
    </button>`).join('')}</div>`;
}

const albums = list => `<div class="shelf">${list.map(a => `
  <a class="single" href="#/album/${esc(a.id)}">
    <span class="sleeve"><span class="disc"></span><span class="cover">${img(a.art)}</span></span>
    <b>${esc(a.title)}</b><span>${esc(a.sub)}</span></a>`).join('')}</div>`;

const playAll = tracks => (tracks.length ? `<button class="btn" data-act="play" data-l="${register(tracks)}" data-i="0">${ico('play')}Speel alles</button>` : '');
const section = (title, body, note = '') => `<section><h2>${title}</h2>${note ? `<p class="note">${note}</p>` : ''}${body}</section>`;
const empty = (title, text, action = '') => `<div class="empty"><h2>${title}</h2><p>${text}</p>${action}</div>`;
const failed = what => (!navigator.onLine ? `<div class="fail"><p>Je bent offline. Muziek op dit toestel speelt gewoon.</p><a class="btn" href="#/offline">Speel offline muziek</a></div>` : `<div class="fail"><p>${what} laden lukt niet. Controleer je verbinding.</p><button class="btn quiet" data-act="retry">Probeer opnieuw</button></div>`);
const catalogNote = () => (yt.enabled() ? 'Hele nummers via YouTube.' : 'Fragmenten van 30 seconden. <a href="#/youtube">Zet hele nummers aan</a>');
const loading = '<div class="loading" role="status">Laden</div>';

/* ---------- schermen ---------- */
async function home(token) {
  main.innerHTML = `<h1>Wat zet je op?</h1>
    ${store.recent.length ? section('Laatst gespeeld', singles(store.recent.slice(0, 10))) : ''}
    <div id="full">${section('Hele nummers', loading)}</div>
    <div id="chart">${section('Top 50', loading)}</div>`;
  if (!navigator.onLine) {
    $('#full').innerHTML = failed('Muziek');
    $('#chart').innerHTML = '';
    return;
  }
  const fill = async (id, load, html, what) => {
    let out;
    try { out = html(await load()); } catch { out = failed(what); }
    if (token !== renderToken) return;
    $(id).innerHTML = out;
    mark();
  };
  let region = api.country.toUpperCase();
  try { region = new Intl.DisplayNames(['nl'], { type: 'region' }).of(region); } catch { /* code tonen */ }
  await Promise.all([
    fill('#full', api.trendingFull, t => section('Hele nummers', singles(t), 'Populair op Audius, gratis van begin tot eind.'), 'Hele nummers'),
    fill('#chart', api.chart, t => section(`Top 50 in ${esc(region)}`, rows(t, { ranked: true }), catalogNote()), 'De top 50'),
  ]);
}

let searchTimer, filter = 'all';
function search(token, _, params) {
  const q = params.get('q') || '';
  main.innerHTML = `<h1 class="sr">Zoeken</h1>
    <form class="search" role="search">${ico('search')}<input type="search" name="q" value="${esc(q)}" placeholder="Nummer, artiest of album" aria-label="Zoek muziek" autocomplete="off" enterkeyhint="search"></form>
    <div class="chips" role="group" aria-label="Filter">
      <button data-act="filter" data-f="all" aria-pressed="${filter === 'all'}">Alles</button>
      <button data-act="filter" data-f="full" aria-pressed="${filter === 'full'}">Alleen hele nummers</button>
    </div><div id="results" aria-live="polite"></div>`;
  const input = $('.search input');
  if (!q) input.focus();
  $('.search').addEventListener('submit', e => { e.preventDefault(); input.blur(); run(input.value.trim()); });
  input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => run(input.value.trim()), 450);
  });
  if (q) return results(q, token);
}
function run(q) {
  clearTimeout(searchTimer);
  if (!$('#results')) return;
  history.replaceState(null, '', '#/zoek' + (q ? '?q=' + encodeURIComponent(q) : ''));
  results(q, ++renderToken);
}
async function results(q, token) {
  const box = $('#results');
  lists = [];
  if (!q) { box.innerHTML = ''; return; }
  box.innerHTML = loading;
  const [cat, full] = await Promise.allSettled([filter === 'all' ? api.searchCatalog(q) : Promise.resolve([]), api.searchFull(q)]);
  if (token !== renderToken) return;
  const c = cat.value || [], f = full.value || [];
  const bySeen = new Set();
  const found = c.filter(t => t.albumId && !bySeen.has(t.albumId) && bySeen.add(t.albumId))
    .slice(0, 12).map(t => ({ id: t.albumId, title: t.album, sub: t.artist, art: t.art }));
  let html = '';
  if (cat.status === 'rejected') html += failed('De catalogus');
  if (c.length) html += section('Nummers', rows(c.slice(0, 20)), catalogNote());
  if (found.length) html += section('Albums', albums(found));
  if (full.status === 'rejected') html += failed('Hele nummers');
  if (f.length) html += section('Hele nummers', rows(f), 'Van Audius, van begin tot eind.');
  box.innerHTML = html || empty(`Niets gevonden voor “${esc(q)}”`, 'Controleer de spelling of zoek alleen op artiest.');
  mark();
}

function library() {
  main.innerHTML = `<h1>Bibliotheek</h1>
    <form class="newlist"><input name="name" maxlength="60" required placeholder="Naam van je afspeellijst" aria-label="Naam van je afspeellijst"><button class="btn">Maak lijst</button></form>
    <ul class="lists">
      <li><a href="#/bewaard"><span class="thumb liked">${ico('heart')}</span><span class="names"><b>Bewaarde nummers</b><span>${count(store.likes)}</span></span></a></li>
      <li><a href="#/offline"><span class="thumb">${ico('down-to')}</span><span class="names"><b>Op dit toestel</b><span>${count(store.offline)}, speelt offline</span></span></a></li>
      ${store.lists.map(l => `<li><a href="#/lijst/${esc(l.id)}"><span class="thumb">${img(small(l.tracks[0]?.art || ''))}</span><span class="names"><b>${esc(l.name)}</b><span>${count(l.tracks)}</span></span></a></li>`).join('')}
      <li><a href="#/youtube"><span class="thumb">${ico('play')}</span><span class="names"><b>Hele nummers via YouTube</b><span>${yt.enabled() ? 'Staat aan' : 'Staat uit'}</span></span></a></li>
    </ul>`;
  $('.newlist').addEventListener('submit', e => {
    e.preventDefault();
    const name = e.target.elements.name.value.trim();
    if (name) location.hash = '#/lijst/' + lib.createList(name).id;
  });
}
const count = a => `${a.length} ${a.length === 1 ? 'nummer' : 'nummers'}`;
const goSearch = '<a class="btn" href="#/zoek">Zoek muziek</a>';

function likes() {
  main.innerHTML = `<h1>Bewaarde nummers</h1><div class="actions">${playAll(store.likes)}</div>` +
    (store.likes.length ? rows(store.likes) : empty('Nog niets bewaard', 'Tik op het hartje naast een nummer om het hier terug te vinden.', goSearch));
}
function playlist(_, id) {
  const l = lib.getList(id);
  if (!l) { main.innerHTML = empty('Deze lijst bestaat niet meer', 'Ga terug naar je bibliotheek.', '<a class="btn" href="#/bibliotheek">Naar bibliotheek</a>'); return; }
  main.innerHTML = `<h1>${esc(l.name)}</h1><div class="actions">${playAll(l.tracks)}<button class="btn quiet" data-act="dellist" data-id="${esc(id)}">Verwijder lijst</button></div>` +
    (l.tracks.length ? rows(l.tracks, { listId: id }) : empty('Deze lijst is nog leeg', 'Zoek een nummer, tik op de drie puntjes en kies deze lijst.', goSearch));
}
async function albumView(token, id) {
  main.innerHTML = loading;
  const a = await api.album(id);
  if (token !== renderToken) return;
  main.innerHTML = `<header class="albumhead"><span class="sleeve"><span class="disc"></span><span class="cover">${img(a.art)}</span></span>
    <div><h1>${esc(a.title)}</h1><p><a href="#/artiest/${esc(a.artistId)}">${esc(a.artist)}</a>, ${esc(a.year)}</p>${playAll(a.tracks)}</div></header>
    <p class="note">${catalogNote()}</p>${rows(a.tracks, { ranked: true })}`;
}
async function artistView(token, id) {
  main.innerHTML = loading;
  const a = await api.artist(id);
  if (token !== renderToken) return;
  main.innerHTML = `<h1>${esc(a.name)}</h1><div class="actions">${playAll(a.tracks)}</div>
    ${section('Nummers', rows(a.tracks), catalogNote())}${a.albums.length ? section('Albums en singles', albums(a.albums)) : ''}`;
}

const mb = n => (n > 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB');
async function offlineView(token) {
  const own = store.offline;
  main.innerHTML = `<h1>Op dit toestel</h1>
    <div class="actions">${playAll(own)}<label class="btn ${own.length ? 'quiet' : ''} pick">${ico('plus')}Voeg muziekbestanden toe<input class="sr" type="file" multiple accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus"></label></div>
    <p class="note" id="progress" role="status">${own.length ? `${count(own)}, ${mb(own.reduce((s, t) => s + (t.size || 0), 0))}. Speelt zonder internet en met je scherm uit.` : ''}</p>
    ${own.length ? rows(own) : empty('Nog geen offline muziek', 'Voeg mp3’s of andere muziekbestanden van je telefoon of computer toe, of bewaar hieronder een nummer.')}
    <div id="saveable">${navigator.onLine ? section('Gratis te bewaren', loading) : ''}</div>`;
  $('.pick input').addEventListener('change', async e => {
    const files = [...e.target.files];
    if (!files.length) return;
    e.target.disabled = true;
    try {
      const r = await offline.importFiles(files, (i, n) => { const p = $('#progress'); if (p) p.textContent = `Bestand ${i} van ${n} toevoegen`; });
      toast(r.errors.length ? `${count({ length: r.added })} toegevoegd. Dit lukte niet: ${r.errors.slice(0, 2).join(', ')}` : r.added ? `${count({ length: r.added })} toegevoegd` : 'Deze nummers stonden er al');
    } catch (x) { toast(saveError(x)); }
    if (location.hash === '#/offline') route();
  });
  if (!navigator.onLine) return;
  let html;
  try {
    const t = (await api.saveable()).filter(x => !offline.has(x.id));
    html = t.length ? section('Gratis te bewaren', rows(t), 'De artiest laat deze nummers downloaden. Tik op de drie puntjes en kies Bewaar offline.') : '';
  } catch { html = failed('Gratis nummers'); }
  if (token === renderToken) $('#saveable').innerHTML = html;
}
const saveError = e => (e?.name === 'QuotaExceededError' ? 'Er is geen opslagruimte meer. Verwijder eerst een nummer.'
  : e?.code === 'forbidden' ? 'De artiest laat dit nummer niet downloaden.' : 'Bewaren lukt niet. Controleer je verbinding.');

function youtubeView() {
  const step = (href, label) => `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
  const legal = `<p class="note small">De video komt van YouTube. Daarbij gelden de ${step('https://www.youtube.com/t/terms', 'voorwaarden van YouTube')} en het ${step('https://policies.google.com/privacy', 'privacybeleid van Google')}.</p>`;
  if (yt.enabled()) {
    main.innerHTML = `<h1>Hele nummers via YouTube</h1><div class="prose"><p>Staat aan. Tik op een nummer en de video speelt helemaal af. Vindt YouTube niets, dan hoor je het fragment.</p>
      <p>Laat de app open tijdens het luisteren: YouTube stopt als je scherm vergrendelt. <a href="#/offline">Muziek op dit toestel</a> speelt wel door.</p>
      <button class="btn quiet" data-act="ytoff">Verwijder sleutel</button>${legal}</div>`;
    return;
  }
  main.innerHTML = `<h1>Hele nummers via YouTube</h1><div class="prose">
    <p>Je hebt een gratis sleutel van Google nodig. Daarmee kun je ongeveer 100 nieuwe nummers per dag opzoeken. Nummers die je al speelde, tellen een maand lang niet opnieuw mee.</p>
    <ol>
      <li>Log in op ${step('https://console.cloud.google.com/projectcreate', 'Google Cloud')} en maak een project. De naam maakt niet uit.</li>
      <li>Open ${step('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data API v3')} en zet die aan.</li>
      <li>Ga naar ${step('https://console.cloud.google.com/apis/credentials', 'Inloggegevens')} en maak een API-sleutel.</li>
      <li>Beperk de sleutel tot YouTube Data API v3 en tot de website <code>${esc(location.origin)}/*</code>. Zo kan niemand anders hem gebruiken.</li>
      <li>Plak de sleutel hieronder.</li>
    </ol>
    <form class="newlist"><input name="key" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="API-sleutel" aria-label="YouTube API-sleutel"><button class="btn">Bewaar sleutel</button></form>
    <p class="keyerror" role="alert"></p>
    <p class="note small">De sleutel blijft op dit toestel en gaat alleen naar Google.</p>${legal}</div>`;
  $('.newlist').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button', e.target), err = $('.keyerror');
    btn.disabled = true; err.textContent = '';
    try {
      await yt.setKey(e.target.elements.key.value.trim());
      yt.prepare().catch(() => {});
      toast('Hele nummers staan aan');
      if (location.hash === '#/youtube') route();
    } catch (x) { err.textContent = yt.errorText[x.code] || yt.errorText.other; btn.disabled = false; }
  });
}

const routes = { '': home, zoek: search, bibliotheek: library, bewaard: likes, lijst: playlist, album: albumView, artiest: artistView, youtube: youtubeView, offline: offlineView };
async function route() {
  const token = ++renderToken;
  clearTimeout(searchTimer);
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, id] = path.split('/');
  lists = [];
  const tab = { '': '', zoek: 'zoek', bibliotheek: 'bibliotheek', bewaard: 'bibliotheek', lijst: 'bibliotheek', youtube: 'bibliotheek', offline: 'bibliotheek' }[name];
  document.querySelectorAll('nav a').forEach(a => {
    if (tab !== undefined && a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  scrollTo(0, 0);
  try { await (routes[name] || home)(token, id, new URLSearchParams(query)); }
  catch { if (token === renderToken) main.innerHTML = failed('Deze pagina'); }
  if (token === renderToken) mark();
}

/* ---------- menu per nummer ---------- */
function openMenu(t, listId) {
  sheetTrack = t; sheetList = listId;
  const q = encodeURIComponent(`${t.artist} ${t.title}`);
  const item = (act, icon, label, extra = '') => `<button data-act="${act}" ${extra}>${ico(icon)}${label}</button>`;
  const ext = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener">${label}</a>`;
  sheet.innerHTML = `<header><span class="thumb">${img(small(t.art))}</span><span class="names"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span>
      <button class="icon" data-act="close" aria-label="Sluit">${ico('close')}</button></header>
    ${t.full ? '' : `<div class="elsewhere"><p>Hele nummer beluisteren op</p><div>${ext('https://www.youtube.com/results?search_query=' + q, 'YouTube')}${ext('https://open.spotify.com/search/' + q, 'Spotify')}${t.link ? ext(t.link, 'Apple Music') : ''}</div></div>`}
    <div class="menu">
      ${offline.has(t.id) ? item('unsave', 'close', 'Verwijder van dit toestel') : t.canSave ? item('save', 'down-to', 'Bewaar offline') : ''}
      ${item('qnext', 'next', 'Speel hierna')}${item('qend', 'queue', 'Zet in wachtrij')}
      ${t.artistId ? item('go', 'user', 'Naar artiest', `data-href="#/artiest/${esc(t.artistId)}"`) : ''}
      ${t.albumId ? item('go', 'disc', 'Naar album', `data-href="#/album/${esc(t.albumId)}"`) : ''}
      ${listId ? item('unlist', 'close', 'Haal uit deze lijst') : ''}
    </div>
    <h3>Zet in afspeellijst</h3>
    <div class="menu">${store.lists.map(l => item('addlist', 'plus', esc(l.name), `data-id="${esc(l.id)}"`)).join('')}</div>
    <form class="newlist"><input name="name" maxlength="60" required placeholder="Nieuwe lijst" aria-label="Naam van nieuwe lijst"><button class="btn quiet">Maak en voeg toe</button></form>`;
  $('form', sheet).addEventListener('submit', e => {
    e.preventDefault();
    const name = e.target.elements.name.value.trim();
    if (!name) return;
    lib.addToList(lib.createList(name).id, t);
    sheet.close();
    toast(`Toegevoegd aan ${name}`);
  });
  if (!sheet.open) sheet.showModal();
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  // In een open dialoog zetten, anders ligt de melding erachter.
  (sheet.open ? sheet : document.body).append(el);
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

/* ---------- klikken ---------- */
const actions = {
  play: d => {
    const l = lists[d.l], t = l[d.i];
    if (P.current()?.id === t.id && !media.ended) P.toggle(); else P.playList(l, +d.i);
  },
  like: d => like(d.l === undefined ? P.current() : lists[d.l][d.i]),
  menu: d => openMenu(d.l === undefined ? P.current() : lists[d.l][d.i], d.list),
  filter: d => {
    filter = d.f;
    document.querySelectorAll('.chips button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === filter));
    run($('.search input').value.trim());
  },
  retry: () => route(),
  dellist: d => {
    if (!confirm(`“${lib.getList(d.id).name}” verwijderen?`)) return;
    lib.deleteList(d.id);
    location.hash = '#/bibliotheek';
  },
  save: async () => {
    const t = sheetTrack;
    sheet.close();
    toast(`${t.title} wordt bewaard`);
    try { await offline.download(t); toast(`${t.title} speelt nu offline`); } catch (x) { return toast(saveError(x)); }
    if (/^#\/(offline|bibliotheek)$/.test(location.hash)) route();
  },
  unsave: async () => {
    const t = sheetTrack, own = t.id.startsWith('me:');
    if (own && !confirm(`“${t.title}” verwijderen uit Groef? Je oorspronkelijke bestand blijft bestaan.`)) return;
    sheet.close();
    try { await offline.remove(t.id); toast('Verwijderd van dit toestel'); } catch { toast('Verwijderen lukt niet.'); }
    route();
  },
  ytoff: async () => { await yt.setKey(''); route(); toast('Sleutel verwijderd'); },
  full: () => { if (yt.enabled()) return openMenu(P.current()); now.close(); location.hash = '#/youtube'; },
  close: (_, el) => el.closest('dialog').close(),
  qnext: () => { P.enqueue(sheetTrack, true); sheet.close(); toast('Speelt hierna'); },
  qend: () => { P.enqueue(sheetTrack, false); sheet.close(); toast('Staat in de wachtrij'); },
  go: d => { sheet.close(); if (now.open) now.close(); location.hash = d.href; },
  addlist: d => {
    const ok = lib.addToList(d.id, sheetTrack), { name } = lib.getList(d.id);
    sheet.close();
    toast(ok ? `Toegevoegd aan ${name}` : `Staat al in ${name}`);
    if (ok && location.hash === '#/lijst/' + d.id) route();
  },
  unlist: () => { lib.removeFromList(sheetList, sheetTrack.id); sheet.close(); route(); },
  toggle: () => P.toggle(),
  next: () => P.next(),
  prev: () => P.prev(),
  shuffle: () => P.toggleShuffle(),
  repeat: () => P.cycleRepeat(),
  jump: d => P.load(+d.i),
  open: () => { 
    // Niet modaal: de YouTube-video moet er zichtbaar boven kunnen liggen.
    now.show();
    document.body.classList.add('now-open');
    all('nav, main, .bar', el => { el.inert = true; });
    drawQueue();
  },
};
function like(t) {
  if (!t) return;
  const y = lib.toggleLike(t);
  document.querySelectorAll('[data-like]').forEach(b => { if (b.dataset.like === t.id) b.setAttribute('aria-pressed', y); });
  if (location.hash === '#/bewaard') route();
}
document.addEventListener('click', e => {
  if (e.target === sheet) return sheet.close();   // tik naast het menu
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act](el.dataset, el);
});
now.addEventListener('close', () => {
  document.body.classList.remove('now-open');
  all('nav, main, .bar', el => { el.inert = false; });
  $('.bar-open').focus({ preventScroll: true });
});
// Hoezen die niet laden (bijvoorbeeld offline) worden een muzieknoot.
document.addEventListener('error', e => {
  if (e.target.tagName === 'IMG') e.target.outerHTML = ico('note');
}, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && now.open && !sheet.open) now.close();
  if (e.code === 'Space' && !e.target.closest('input, button, a')) { e.preventDefault(); P.toggle(); }
});

/* ---------- speler ---------- */
const all = (s, fn) => document.querySelectorAll(s).forEach(fn);
function mark() {
  const id = P.current()?.id;
  all('#main [data-id]', el => el.classList.toggle('on', !!id && el.dataset.id === id));
}
function drawQueue() {
  all('[data-act=shuffle]', b => b.setAttribute('aria-pressed', player.shuffle));
  all('[data-act=repeat]', b => {
    b.setAttribute('aria-pressed', player.repeat !== 'off');
    b.setAttribute('aria-label', { off: 'Herhalen staat uit', all: 'Herhaalt alles', one: 'Herhaalt dit nummer' }[player.repeat]);
    b.classList.toggle('one', player.repeat === 'one');
  });
  if (!now.open) return;
  const up = player.queue.slice(player.index + 1, player.index + 31);
  $('#queue').innerHTML = up.length ? `<h2>Hierna</h2><ol class="rows">${up.map((t, k) => `<li class="row"><button class="row-play" data-act="jump" data-i="${player.index + 1 + k}">
    <span class="thumb">${img(small(t.art))}</span><span class="names"><b>${esc(t.title)}</b><span>${esc(t.artist)}</span></span></button></li>`).join('')}</ol>` : '';
}
P.on('queue', drawQueue);
P.on('track', t => {
  document.body.classList.add('has-track');
  all('[data-p=title]', e => { e.textContent = t.title; });
  all('[data-p=artist]', e => { e.textContent = t.artist; });
  all('[data-p=art]', e => { e.innerHTML = img(t.art); });
  all('.p-like', b => { b.dataset.like = t.id; b.setAttribute('aria-pressed', lib.isLiked(t.id)); });
  document.title = `${t.title} van ${t.artist}`;
  mark(); drawQueue(); drawTime();
});
P.on('state', () => {
  document.body.classList.toggle('playing', !media.paused && !media.ended);
  all('[data-act=toggle]', b => {
    b.innerHTML = ico(media.paused ? 'play' : 'pause');
    b.setAttribute('aria-label', media.paused ? 'Speel' : 'Pauzeer');
  });
});
P.on('source', s => {
  document.body.classList.toggle('yt', s === 'yt');
  all('[data-p=preview]', e => { e.hidden = s === 'yt' || P.current().full; });
});
P.on('notice', toast);
P.on('tap', () => toast('Tik op de video om te starten'));
P.on('fail', ({ track, more }) => toast(`${track.title} speelt niet af.${more ? ' We gaan door met het volgende.' : ''}`));

let seeking = false;
function drawTime() {
  if (seeking) return;
  const d = Number.isFinite(media.duration) ? media.duration : P.current()?.dur || 0;
  const pct = d ? Math.min(100, media.currentTime / d * 100) : 0;
  all('.seek', r => {
    r.value = pct; r.style.setProperty('--v', pct + '%');
    r.setAttribute('aria-valuetext', `${time(media.currentTime)} van ${time(d)}`);
  });
  all('[data-p=cur]', e => { e.textContent = time(media.currentTime); });
  all('[data-p=dur]', e => { e.textContent = time(d); });
}
P.on('time', drawTime);
all('.seek', r => {
  r.addEventListener('input', () => { seeking = true; r.style.setProperty('--v', r.value + '%'); });
  r.addEventListener('change', () => {
    seeking = false;
    if (Number.isFinite(media.duration)) media.currentTime = r.value / 100 * media.duration;
  });
});
const vol = $('#volume');
const drawVol = () => vol.style.setProperty('--v', vol.value + '%');
vol.value = store.volume * 100; drawVol();
vol.addEventListener('input', () => { P.setVolume(vol.value / 100); drawVol(); });

window.addEventListener('hashchange', route);
route();
if (yt.enabled()) yt.prepare().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
