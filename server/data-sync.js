import fs from 'fs';
import path from 'path';
import { getRoots, getRoot } from './db.js';
import {
  plannerDataPath,
  resolveRootFolderPath,
  targetProjectPath,
} from './paths.js';
import { readJson, readText, writeTextIfChanged } from './utils.js';
import { parseCsv, serializeCsv } from './data-csv.js';
import { parseRootVariables, applyRootVariableValues } from './data-gd.js';

const DATA_EXTS = {
  '.csv': 'csv',
  '.json': 'json',
  '.gd': 'gd',
};

function toPosix(rel) {
  return String(rel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function joinPosix(...parts) {
  return parts
    .map(toPosix)
    .filter(Boolean)
    .join('/');
}

function folderTitle(slug) {
  return String(slug || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function dataTypeFromName(name) {
  const ext = path.extname(name || '').toLowerCase();
  return DATA_EXTS[ext] || null;
}

function isInside(parent, child) {
  const root = path.resolve(parent);
  const target = path.resolve(child);
  if (target === root) return true;
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  return target.startsWith(prefix);
}

function listEntries(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

export function ensurePlannerDataDir(workspacePath) {
  const dir = plannerDataPath(workspacePath);
  if (!dir) return null;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function ensureAllPlannerData() {
  for (const root of getRoots()) {
    const folder = resolveRootFolderPath(root);
    if (folder) ensurePlannerDataDir(folder);
  }
}

function makeFileNode({ id, name, type, origin }) {
  return {
    id,
    name,
    title: name,
    kind: 'file',
    type,
    origin,
    children: [],
  };
}

function makeFolderNode({ id, name, origin, isRoot = false, children = [] }) {
  return {
    id,
    name,
    title: isRoot ? 'Data' : folderTitle(name),
    kind: 'folder',
    origin,
    isRoot,
    children,
  };
}

function mergeChildren(internalChildren, externalChildren) {
  const internalNames = new Set(internalChildren.map((c) => c.name.toLowerCase()));
  const externalNames = new Set(externalChildren.map((c) => c.name.toLowerCase()));
  const out = [];
  for (const child of [...internalChildren, ...externalChildren]) {
    const clash =
      internalNames.has(child.name.toLowerCase()) &&
      externalNames.has(child.name.toLowerCase());
    out.push({
      ...child,
      title: clash ? `${child.title} (${child.origin === 'external' ? 'e' : 'i'})` : child.title,
    });
  }
  out.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
  });
  return out;
}

function scanExternalDir(absDir, relFromExt, groupRel) {
  const folders = [];
  const files = [];
  for (const entry of listEntries(absDir)) {
    if (entry.name.startsWith('.') || entry.name === 'meta.json') continue;
    const childAbs = path.join(absDir, entry.name);
    const childRel = joinPosix(relFromExt, entry.name);
    if (entry.isDirectory()) {
      folders.push(
        makeFolderNode({
          id: `de::${groupRel}::${childRel}`,
          name: entry.name,
          origin: 'external',
          children: scanExternalDir(childAbs, childRel, groupRel),
        })
      );
    } else if (entry.isFile()) {
      const type = dataTypeFromName(entry.name);
      if (!type) continue;
      files.push(
        makeFileNode({
          id: `e::${groupRel}::${childRel}`,
          name: entry.name,
          type,
          origin: 'external',
        })
      );
    }
  }
  folders.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  files.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  return [...folders, ...files];
}

function addFilePathToTree(rootList, posixPath, groupRel, origin) {
  const type = dataTypeFromName(posixPath);
  if (!type) return;
  const parts = toPosix(posixPath).split('/').filter(Boolean);
  if (!parts.length) return;
  let list = rootList;
  let walked = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const isFile = i === parts.length - 1;
    walked.push(part);
    const walkedRel = walked.join('/');
    if (isFile) {
      list.push(
        makeFileNode({
          id: `f::${groupRel}::${toPosix(posixPath)}`,
          name: part,
          type,
          origin,
        })
      );
      return;
    }
    let folder = list.find((n) => n.kind === 'folder' && n.name.toLowerCase() === part.toLowerCase());
    if (!folder) {
      folder = makeFolderNode({
        id: `de::${groupRel}::${walkedRel}`,
        name: part,
        origin,
        children: [],
      });
      list.push(folder);
    }
    list = folder.children;
  }
}

function applyExternalMeta(meta, groupRel, targetRoot, childrenExternal) {
  if (typeof meta.path === 'string' && meta.path.trim()) {
    const extRoot = path.resolve(targetRoot, meta.path);
    if (fs.existsSync(extRoot)) {
      const stat = fs.statSync(extRoot);
      if (stat.isDirectory()) {
        childrenExternal.push(...scanExternalDir(extRoot, '', groupRel));
      } else if (stat.isFile()) {
        const type = dataTypeFromName(extRoot);
        if (type) {
          childrenExternal.push(
            makeFileNode({
              id: `e::${groupRel}::${path.basename(extRoot)}`,
              name: path.basename(extRoot),
              type,
              origin: 'external',
            })
          );
        }
      }
    }
  }

  if (Array.isArray(meta.files)) {
    const fileNodes = [];
    for (const raw of meta.files) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      addFilePathToTree(fileNodes, toPosix(raw), groupRel, 'external');
    }
    childrenExternal.push(...fileNodes);
  }
}

function scanLocalDir(absDir, relPosix, targetRoot) {
  const childrenInternal = [];
  const childrenExternal = [];
  const meta = readJson(path.join(absDir, 'meta.json'), {}) || {};

  for (const entry of listEntries(absDir)) {
    if (entry.name.startsWith('.') || entry.name === 'meta.json') continue;
    const childAbs = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      childrenInternal.push(scanLocalDir(childAbs, joinPosix(relPosix, entry.name), targetRoot));
    } else if (entry.isFile()) {
      const type = dataTypeFromName(entry.name);
      if (!type) continue;
      childrenInternal.push(
        makeFileNode({
          id: `i::${joinPosix(relPosix, entry.name)}`,
          name: entry.name,
          type,
          origin: 'internal',
        })
      );
    }
  }

  applyExternalMeta(meta, relPosix, targetRoot, childrenExternal);

  return makeFolderNode({
    id: relPosix ? `d::${relPosix}` : 'd::',
    name: relPosix ? path.basename(absDir) : 'data',
    origin: 'internal',
    isRoot: !relPosix,
    children: mergeChildren(childrenInternal, childrenExternal),
  });
}

function rootPaths(rootId) {
  const root = getRoot(rootId);
  if (!root) throw new Error('Root not found');
  const workspace = resolveRootFolderPath(root);
  if (!workspace) throw new Error('Project folder not found');
  const target = targetProjectPath(workspace);
  const dataDir = plannerDataPath(workspace);
  return { root, workspace, target, dataDir };
}

export function scanDataTree(rootId) {
  const { workspace, target, dataDir } = rootPaths(rootId);
  ensurePlannerDataDir(workspace);
  return scanLocalDir(dataDir, '', target);
}

function parseFileId(id) {
  if (typeof id !== 'string' || !id.includes('::')) return null;
  const [kind, ...rest] = id.split('::');
  if (!rest.length) return null;
  if (kind === 'i') {
    return { kind, rel: rest.join('::') };
  }
  if (kind === 'e' || kind === 'f' || kind === 'de') {
    return { kind, groupRel: rest[0] || '', rel: rest.slice(1).join('::') };
  }
  return null;
}

function readGroupMeta(dataDir, groupRel) {
  const folder = groupRel ? path.join(dataDir, ...toPosix(groupRel).split('/')) : dataDir;
  return {
    folder,
    meta: readJson(path.join(folder, 'meta.json'), {}) || {},
  };
}

function resolveExternalFolder(target, meta) {
  if (typeof meta.path !== 'string' || !meta.path.trim()) return null;
  const abs = path.resolve(target, meta.path);
  if (!fs.existsSync(abs)) return null;
  const stat = fs.statSync(abs);
  if (stat.isDirectory()) return abs;
  if (stat.isFile()) return path.dirname(abs);
  return null;
}

function resolveDataFile(rootId, fileId) {
  const parsed = parseFileId(fileId);
  if (!parsed || parsed.kind === 'de') return null;
  const { target, dataDir } = rootPaths(rootId);

  if (parsed.kind === 'i') {
    const abs = path.resolve(dataDir, ...toPosix(parsed.rel).split('/'));
    if (!isInside(dataDir, abs)) throw new Error('Invalid data path');
    return abs;
  }

  const { meta } = readGroupMeta(dataDir, parsed.groupRel);

  if (parsed.kind === 'e') {
    const extRoot = resolveExternalFolder(target, meta);
    if (!extRoot) throw new Error('External path not found');
    const abs = parsed.rel
      ? path.resolve(extRoot, ...toPosix(parsed.rel).split('/'))
      : extRoot;
    if (!isInside(extRoot, abs)) throw new Error('Invalid data path');
    return abs;
  }

  const listed = (Array.isArray(meta.files) ? meta.files : [])
    .filter((p) => typeof p === 'string')
    .map((p) => toPosix(p));
  const wanted = toPosix(parsed.rel);
  const match = listed.find((p) => p === wanted);
  if (!match) throw new Error('File is not listed in meta.json');
  const abs = path.resolve(target, ...wanted.split('/'));
  return abs;
}

function collectExternalWatchFromMeta(meta, target, into) {
  if (typeof meta.path === 'string' && meta.path.trim()) {
    const abs = path.resolve(target, meta.path);
    if (fs.existsSync(abs)) into.add(abs);
  }
  if (Array.isArray(meta.files)) {
    for (const raw of meta.files) {
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const abs = path.resolve(target, raw);
      if (fs.existsSync(abs)) into.add(abs);
      else {
        const parent = path.dirname(abs);
        if (fs.existsSync(parent)) into.add(parent);
      }
    }
  }
}

function collectLocalMetaWatch(dir, target, into) {
  const meta = readJson(path.join(dir, 'meta.json'), {});
  if (meta) collectExternalWatchFromMeta(meta, target, into);
  for (const entry of listEntries(dir)) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    collectLocalMetaWatch(path.join(dir, entry.name), target, into);
  }
}

export function collectDataWatchPaths() {
  const paths = new Set();
  for (const root of getRoots()) {
    const workspace = resolveRootFolderPath(root);
    if (!workspace) continue;
    const dataDir = plannerDataPath(workspace);
    const target = targetProjectPath(workspace);
    if (dataDir && fs.existsSync(dataDir)) {
      paths.add(dataDir);
      collectLocalMetaWatch(dataDir, target, paths);
    }
  }
  return [...paths];
}

export function findRootIdForDataPath(filePath) {
  const normalized = path.normalize(filePath);
  for (const root of getRoots()) {
    const workspace = resolveRootFolderPath(root);
    if (!workspace) continue;
    const dataDir = plannerDataPath(workspace);
    const target = targetProjectPath(workspace);
    if (dataDir && isInside(dataDir, normalized)) return root.id;

    const extras = new Set();
    if (dataDir && fs.existsSync(dataDir)) {
      collectLocalMetaWatch(dataDir, target, extras);
    }
    for (const extra of extras) {
      if (isInside(extra, normalized) || path.normalize(extra) === normalized) return root.id;
    }
  }
  return null;
}

export function findDataNode(tree, id) {
  if (!tree) return null;
  if (tree.id === id) return tree;
  for (const child of tree.children || []) {
    const found = findDataNode(child, id);
    if (found) return found;
  }
  return null;
}

function loadTypedContent(absPath, type) {
  const raw = readText(absPath);
  if (raw == null) throw new Error('File not found');

  if (type === 'csv') {
    return { csv: parseCsv(raw) };
  }
  if (type === 'json') {
    try {
      const parsed = JSON.parse(raw);
      return { json: JSON.stringify(parsed, null, 2) + '\n' };
    } catch (e) {
      return { json: raw, error: e.message || 'Invalid JSON' };
    }
  }
  if (type === 'gd') {
    const { variables } = parseRootVariables(raw);
    return {
      gd: {
        variables: variables.map((v) => ({
          name: v.name,
          value: v.value,
          type: v.type || '',
        })),
      },
    };
  }
  throw new Error('Unsupported file type');
}

export function getDataFile(rootId, fileId) {
  const abs = resolveDataFile(rootId, fileId);
  if (!abs) throw new Error('File not found');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error('File not found');
  const type = dataTypeFromName(abs);
  if (!type) throw new Error('Unsupported file type');
  return {
    id: fileId,
    type,
    ...loadTypedContent(abs, type),
  };
}

export function setDataFile(rootId, fileId, payload) {
  const abs = resolveDataFile(rootId, fileId);
  if (!abs) throw new Error('File not found');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error('File not found');
  const type = dataTypeFromName(abs);
  if (!type) throw new Error('Unsupported file type');

  if (type === 'csv') {
    const headers = payload.csv?.headers;
    const rows = payload.csv?.rows;
    if (!Array.isArray(headers) || !Array.isArray(rows)) {
      throw new Error('csv.headers and csv.rows required');
    }
    writeTextIfChanged(abs, serializeCsv(headers, rows));
  } else if (type === 'json') {
    if (typeof payload.json !== 'string') throw new Error('json text required');
    let parsed;
    try {
      parsed = JSON.parse(payload.json);
    } catch (e) {
      throw new Error(e.message || 'Invalid JSON');
    }
    writeTextIfChanged(abs, JSON.stringify(parsed, null, 2) + '\n');
  } else if (type === 'gd') {
    const vars = payload.gd?.variables;
    if (!Array.isArray(vars)) throw new Error('gd.variables required');
    const valuesByName = {};
    for (const item of vars) {
      if (item && typeof item.name === 'string') {
        valuesByName[item.name] = item.value ?? '';
      }
    }
    const current = readText(abs) ?? '';
    writeTextIfChanged(abs, applyRootVariableValues(current, valuesByName));
  }

  return getDataFile(rootId, fileId);
}
