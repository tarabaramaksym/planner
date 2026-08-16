import fs from 'fs';
import path from 'path';
import os from 'os';

function listWinDrives() {
  const dirs = [];
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZAB') {
    const drive = `${letter}:\\`;
    try {
      if (fs.existsSync(drive)) dirs.push({ name: drive, path: drive });
    } catch {
      /* skip */
    }
  }
  return dirs;
}

function isWinDriveRoot(abs) {
  return process.platform === 'win32' && /^[a-zA-Z]:\\?$/.test(abs);
}

export function listDirectory(rawPath) {
  if (rawPath === undefined || rawPath === null || rawPath === '') {
    if (process.platform === 'win32') {
      return { path: '', parent: null, dirs: listWinDrives() };
    }
    return listDirectory(os.homedir());
  }

  const abs = path.resolve(rawPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new Error('Not a directory');
  }

  const dirs = fs
    .readdirSync(abs, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ name: d.name, path: path.join(abs, d.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  const parent = isWinDriveRoot(abs) ? '' : path.dirname(abs) === abs ? null : path.dirname(abs);

  return { path: abs, parent, dirs };
}
