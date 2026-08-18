import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { getDb } from './db.js';
import { createRoutes } from './routes.js';
import { startWatcher, restartWatcher, markIgnore } from './watcher.js';
import { scanAllRoots } from './fs-sync.js';
import { migrateRootPathsToAbsolute } from './paths.js';
import { ensureAllPlannerData } from './data-sync.js';
import { PORT, DEV_CLIENT_PORT } from './constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

getDb();
migrateRootPathsToAbsolute();

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const clients = new Set();

function broadcast(message) {
  const payload = JSON.stringify(message);
  for (const client of clients) {
    if (client.readyState === 1) client.send(payload);
  }
}

wss.on('connection', (ws) => {
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
});

app.use('/api', createRoutes(broadcast));

const distPath = path.join(__dirname, '..', 'dist');
const isDev = process.argv.includes('--watch');
if (!isDev && fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) return res.status(404).end();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

try {
  scanAllRoots();
  ensureAllPlannerData();
} catch {
  /* empty workspace */
}

startWatcher(broadcast);

server.listen(PORT, () => {
  if (isDev) {
    console.log(`API http://localhost:${PORT}`);
    console.log(`UI  http://localhost:${DEV_CLIENT_PORT}`);
  } else {
    console.log(`System Card Planner running on http://localhost:${PORT}`);
  }
});

export { markIgnore, restartWatcher, broadcast };
