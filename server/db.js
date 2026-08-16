import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'planner.db');

export const DEFAULT_PROJECT_PARENT = path.join(__dirname, '..', 'workspace');

let db;

export function getDb() {
  if (!db) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    initSchema();
  }
  return db;
}

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS roots (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      folder_path TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS coordinates (
      ticket_id TEXT PRIMARY KEY,
      root_id TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      w REAL NOT NULL,
      h REAL NOT NULL
    );
  `);
}

export function getConfig(key, fallback = null) {
  const row = getDb().prepare('SELECT value FROM config WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setConfig(key, value) {
  getDb()
    .prepare('INSERT INTO config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}

export function getDefaultProjectParent() {
  const configured = getConfig('default_project_parent');
  if (configured) return configured;
  const legacy = getConfig('workspace_path');
  if (legacy) return legacy;
  return DEFAULT_PROJECT_PARENT;
}

/** @deprecated use getDefaultProjectParent */
export function getWorkspacePath() {
  return getDefaultProjectParent();
}

export function setDefaultProjectParent(folderPath) {
  const resolved = path.resolve(folderPath);
  setConfig('default_project_parent', resolved);
}

export function getRoots() {
  return getDb().prepare('SELECT * FROM roots ORDER BY title').all();
}

export function getRoot(id) {
  return getDb().prepare('SELECT * FROM roots WHERE id = ?').get(id);
}

export function getRootByFolder(folderPath) {
  return getDb().prepare('SELECT * FROM roots WHERE folder_path = ?').get(folderPath);
}

export function insertRoot({ id, title, folderPath }) {
  getDb().prepare('INSERT INTO roots (id, title, folder_path) VALUES (?, ?, ?)').run(id, title, folderPath);
}

export function updateRootTitle(id, title) {
  getDb().prepare('UPDATE roots SET title = ? WHERE id = ?').run(title, id);
}

export function deleteRoot(id) {
  getDb().prepare('DELETE FROM coordinates WHERE root_id = ?').run(id);
  getDb().prepare('DELETE FROM roots WHERE id = ?').run(id);
}

export function upsertCoordinate({ ticketId, rootId, x, y, w, h }) {
  getDb()
    .prepare(
      `INSERT INTO coordinates (ticket_id, root_id, x, y, w, h)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(ticket_id) DO UPDATE SET
         root_id = excluded.root_id,
         x = excluded.x,
         y = excluded.y,
         w = excluded.w,
         h = excluded.h`
    )
    .run(ticketId, rootId, x, y, w, h);
}

export function getCoordinatesForRoot(rootId) {
  return getDb().prepare('SELECT * FROM coordinates WHERE root_id = ?').all(rootId);
}

export function getCoordinate(ticketId) {
  return getDb().prepare('SELECT * FROM coordinates WHERE ticket_id = ?').get(ticketId);
}

export function deleteCoordinate(ticketId) {
  getDb().prepare('DELETE FROM coordinates WHERE ticket_id = ?').run(ticketId);
}

export function deleteCoordinatesForRoot(rootId) {
  getDb().prepare('DELETE FROM coordinates WHERE root_id = ?').run(rootId);
}

export function clearCoordinatesForRoot(rootId) {
  deleteCoordinatesForRoot(rootId);
}
