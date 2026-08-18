import path from 'path';
import { getDb, getDefaultProjectParent, getRoots } from './db.js';

export const PLANNER_WORKSPACE_DIR = 'planner_workspace';
export const PLANNER_DATA_DIR = 'planner_data';

export function isPlannerWorkspaceDir(absPath) {
  return path.basename(path.normalize(absPath)) === PLANNER_WORKSPACE_DIR;
}

export function plannerWorkspacePath(pickedPath) {
  const abs = path.normalize(path.resolve(pickedPath));
  if (isPlannerWorkspaceDir(abs)) return abs;
  return path.join(abs, PLANNER_WORKSPACE_DIR);
}

export function targetProjectPath(workspacePath) {
  if (!workspacePath) return null;
  const abs = path.normalize(path.resolve(workspacePath));
  if (isPlannerWorkspaceDir(abs)) return path.dirname(abs);
  return abs;
}

export function plannerDataPath(workspacePath) {
  const target = targetProjectPath(workspacePath);
  if (!target) return null;
  return path.join(target, PLANNER_DATA_DIR);
}

export function resolveRootFolderPath(root) {
  if (!root?.folder_path) return null;
  if (path.isAbsolute(root.folder_path)) {
    return path.normalize(root.folder_path);
  }
  return path.normalize(path.join(getDefaultProjectParent(), root.folder_path));
}

export function enrichRoot(root) {
  const folder = resolveRootFolderPath(root);
  return {
    ...root,
    folder_path: folder,
    target_path: targetProjectPath(folder),
  };
}

export function migrateRootPathsToAbsolute() {
  const parent = getDefaultProjectParent();
  const db = getDb();
  for (const root of getRoots()) {
    if (!path.isAbsolute(root.folder_path)) {
      const abs = path.normalize(path.join(parent, root.folder_path));
      db.prepare('UPDATE roots SET folder_path = ? WHERE id = ?').run(abs, root.id);
    }
  }
}

export function isProjectPathRegistered(absPath) {
  const workspace = plannerWorkspacePath(absPath);
  const target = targetProjectPath(workspace);
  return getRoots().some((root) => {
    const existing = resolveRootFolderPath(root);
    if (!existing) return false;
    return (
      path.normalize(existing) === workspace ||
      targetProjectPath(existing) === target
    );
  });
}

export function findRootIdForFilePath(filePath) {
  const normalized = path.normalize(filePath);
  for (const root of getRoots()) {
    const rootPath = resolveRootFolderPath(root);
    if (!rootPath) continue;
    if (normalized === rootPath || normalized.startsWith(rootPath + path.sep)) {
      return root.id;
    }
  }
  return null;
}
