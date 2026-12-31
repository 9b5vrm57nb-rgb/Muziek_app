// Bibliotheek: blijft op dit toestel bewaard in localStorage.
const KEY = 'groef';
const state = { likes: [], lists: [], recent: [], volume: 1, ytKey: '', yt: {}, offline: [] };
try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved && typeof saved === 'object') Object.assign(state, saved);
} catch { /* beschadigde of geblokkeerde opslag: begin leeg */ }

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; }
}
export default state;

export const isLiked = id => state.likes.some(t => t.id === id);
export function toggleLike(t) {
  if (isLiked(t.id)) state.likes = state.likes.filter(x => x.id !== t.id);
  else state.likes.unshift(t);
  save();
  return isLiked(t.id);
}
export const getList = id => state.lists.find(l => l.id === id);
export function createList(name) {
  const l = { id: Date.now().toString(36), name, tracks: [] };
  state.lists.unshift(l);
  save();
  return l;
}
export function deleteList(id) { state.lists = state.lists.filter(l => l.id !== id); save(); }
export function addToList(id, t) {
  const l = getList(id);
  if (!l || l.tracks.some(x => x.id === t.id)) return false;
  l.tracks.push(t);
  save();
  return true;
}
export function removeFromList(id, trackId) {
  const l = getList(id);
  if (l) l.tracks = l.tracks.filter(t => t.id !== trackId);
  save();
}
// Haalt een nummer overal weg.
export function forget(id) {
  const not = t => t.id !== id;
  state.likes = state.likes.filter(not);
  state.recent = state.recent.filter(not);
  state.lists.forEach(l => { l.tracks = l.tracks.filter(not); });
}
export function addRecent(t) {
  state.recent = [t, ...state.recent.filter(x => x.id !== t.id)].slice(0, 20);
  save();
}
