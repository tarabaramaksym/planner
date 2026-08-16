export function readJsonStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeJsonStore(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function readIdSet(storeKey, rootId) {
  const map = readJsonStore(storeKey, {});
  return new Set(map[rootId] || []);
}

export function writeIdSet(storeKey, rootId, set) {
  const map = readJsonStore(storeKey, {});
  map[rootId] = [...set];
  writeJsonStore(storeKey, map);
}
