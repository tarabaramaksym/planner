import chokidar from 'chokidar';
import fs from 'fs';
import { getRoots } from './db.js';
import { syncMetaFromDisk } from './fs-sync.js';
import { findRootIdForFilePath, resolveRootFolderPath } from './paths.js';
import { collectDataWatchPaths, findRootIdForDataPath } from './data-sync.js';

let watcher = null;
let ignoreUntil = 0;
const pendingRoots = new Set();
let debounceTimer = null;

export function markIgnore(ms = 800) {
  ignoreUntil = Date.now() + ms;
}

export function startWatcher(broadcast) {
  if (watcher) watcher.close();

  const workspacePaths = getRoots()
    .map((root) => resolveRootFolderPath(root))
    .filter((p) => p && fs.existsSync(p));
  const paths = [...new Set([...workspacePaths, ...collectDataWatchPaths()])];

  watcher = chokidar.watch(paths.length ? paths : [], {
    ignored: /(^|[\\/])\../,
    ignoreInitial: true,
    persistent: true,
    depth: 99,
    usePolling: process.platform === 'win32',
    interval: 350,
    awaitWriteFinish: {
      stabilityThreshold: 300,
      pollInterval: 100,
    },
  });

  const pendingDataRoots = new Set();
  let dataDebounceTimer = null;

  const schedule = (rootId) => {
    pendingRoots.add(rootId);
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const roots = [...pendingRoots];
      pendingRoots.clear();
      for (const id of roots) {
        try {
          const result = syncMetaFromDisk(id);
          if (result) {
            if (result.changed) markIgnore();
            broadcast({ type: 'tree-changed', rootId: id, external: true });
          }
        } catch {
          /* ignore scan errors during watch */
        }
      }
    }, 400);
  };

  const scheduleData = (rootId) => {
    pendingDataRoots.add(rootId);
    clearTimeout(dataDebounceTimer);
    dataDebounceTimer = setTimeout(() => {
      const roots = [...pendingDataRoots];
      pendingDataRoots.clear();
      try {
        watcher?.add(collectDataWatchPaths());
      } catch {
        /* ignore */
      }
      for (const id of roots) {
        broadcast({ type: 'data-changed', rootId: id, external: true });
      }
    }, 400);
  };

  const handler = (filePath) => {
    if (Date.now() < ignoreUntil) return;
    const dataRootId = findRootIdForDataPath(filePath);
    if (dataRootId) {
      scheduleData(dataRootId);
      return;
    }
    const rootId = findRootIdForFilePath(filePath);
    if (rootId) schedule(rootId);
  };

  watcher.on('add', handler);
  watcher.on('change', handler);
  watcher.on('unlink', handler);
  watcher.on('addDir', handler);
  watcher.on('unlinkDir', handler);

  return watcher;
}

export function restartWatcher(broadcast) {
  return startWatcher(broadcast);
}
