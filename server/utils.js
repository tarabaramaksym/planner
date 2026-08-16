import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs';

export const DEFAULT_GEOMETRY = { x: 16, y: 16, w: 280, h: 168 };
export const INNER_PAD = 16;
export const BOARD_MARGIN = 400;
export const CARD_GAP = 24;
export const COL_GAP = 64;
export const BLOCK_GAP = 80;
export const HEADER_H = 28;
export const SUMMARY_BAND_H = 76;
export const TICKET_COLORS = ['white', 'yellow', 'green', 'red', 'blue'];

export function normalizeColor(color) {
  return TICKET_COLORS.includes(color) ? color : 'white';
}

export function generateId() {
  return uuidv4();
}

function sleepSync(ms) {
  const sab = new SharedArrayBuffer(4);
  const ia = new Int32Array(sab);
  Atomics.wait(ia, 0, 0, ms);
}

export function renameDir(oldPath, newPath) {
  const from = path.resolve(oldPath);
  const to = path.resolve(newPath);
  if (from === to) return;
  if (!fs.existsSync(from)) throw new Error(`Folder not found: ${from}`);
  if (fs.existsSync(to)) throw new Error(`Folder already exists: ${to}`);

  let lastErr;
  for (let i = 0; i < 8; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      lastErr = e;
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      sleepSync(70 * (i + 1));
    }
  }

  fs.cpSync(from, to, { recursive: true });
  fs.rmSync(from, { recursive: true, force: true, maxRetries: 10, retryDelay: 80 });
  if (fs.existsSync(from)) {
    throw lastErr || new Error(`Could not move folder: ${from}`);
  }
}

export function titleToSlug(title) {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'ticket';
}

export function uniqueSlug(baseSlug, existingSlugs) {
  if (!existingSlugs.has(baseSlug)) return baseSlug;
  const short = generateId().slice(0, 8);
  let candidate = `${baseSlug}-${short}`;
  let i = 1;
  while (existingSlugs.has(candidate)) {
    candidate = `${baseSlug}-${short}-${i++}`;
  }
  return candidate;
}

export function readJson(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(filePath, data) {
  return writeJsonIfChanged(filePath, data);
}

export function writeJsonIfChanged(filePath, data) {
  const next = JSON.stringify(data, null, 2) + '\n';
  try {
    if (fs.existsSync(filePath)) {
      const current = fs.readFileSync(filePath, 'utf8');
      if (current === next) return false;
    }
  } catch {
    /* write below */
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, next, 'utf8');
  return true;
}

export function writeTextIfChanged(filePath, content) {
  const next = content ?? '';
  try {
    if (fs.existsSync(filePath)) {
      const current = fs.readFileSync(filePath, 'utf8');
      if (current === next) return false;
    }
  } catch {
    /* write below */
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, next, 'utf8');
  return true;
}

export function readText(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

export function writeText(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content ?? '', 'utf8');
}

export function listDirs(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name);
}

export function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function removeDir(dirPath) {
  if (fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 8, retryDelay: 80 });
  }
}
