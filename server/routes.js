import { Router } from 'express';
import path from 'path';
import { markIgnore, restartWatcher } from './watcher.js';
import { PORT } from './constants.js';
import {
  getRoots,
  getRoot,
  deleteRoot,
} from './db.js';
import { listDirectory } from './browse.js';
import { enrichRoot } from './paths.js';
import {
  createRoot,
  createTicket,
  updateTicketTitle,
  updateTicketGeometry,
  updateTicketColor,
  reparentTicket,
  deleteTicket,
  getTicketContent,
  setTicketContent,
  getDependencies,
  addDependency,
  updateDependency,
  removeDependency,
  buildTreeResponse,
  exportProject,
  importProject,
  scanRoot,
  normalizeLayout,
} from './fs-sync.js';
import { scanDataTree, getDataFile, setDataFile } from './data-sync.js';

export function createRoutes(broadcast) {
  const router = Router();

  router.get('/config', (req, res) => {
    res.json({ port: PORT });
  });

  router.get('/fs', (req, res) => {
    try {
      res.json(listDirectory(req.query.path ?? ''));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/roots', (req, res) => {
    res.json(getRoots().map(enrichRoot));
  });

  router.post('/roots', (req, res) => {
    try {
      const { title, folderPath } = req.body;
      if (!folderPath) return res.status(400).json({ error: 'folderPath required' });
      markIgnore();
      const result = createRoot(title, folderPath);
      restartWatcher(broadcast);
      broadcast({ type: 'roots-changed' });
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/roots/:id/tree', (req, res) => {
    try {
      res.json(buildTreeResponse(req.params.id));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });

  router.post('/roots/:id/normalize', (req, res) => {
    try {
      markIgnore(1500);
      const result = normalizeLayout(req.params.id);
      broadcast({ type: 'tree-changed', rootId: req.params.id });
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/tickets', (req, res) => {
    try {
      const { rootId, parentId, title, geometry } = req.body;
      if (!rootId || !parentId || !title) {
        return res.status(400).json({ error: 'rootId, parentId, title required' });
      }
      markIgnore();
      const result = createTicket(rootId, parentId, title, geometry);
      broadcast({ type: 'tree-changed', rootId });
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.patch('/tickets/:id', (req, res) => {
    try {
      const { rootId, title, parentId, geometry, color, flushToFile } = req.body;
      if (!rootId) return res.status(400).json({ error: 'rootId required' });

      let result;
      let shouldBroadcast = true;
      if (title !== undefined) {
        markIgnore(5000);
        result = updateTicketTitle(rootId, req.params.id, title);
      } else if (parentId !== undefined) {
        markIgnore(5000);
        result = reparentTicket(rootId, req.params.id, parentId);
      } else if (color !== undefined) {
        markIgnore();
        result = updateTicketColor(rootId, req.params.id, color);
      } else if (geometry) {
        const flush = flushToFile !== false;
        if (flush) markIgnore();
        result = updateTicketGeometry(rootId, req.params.id, geometry, flush);
        shouldBroadcast = flush;
      } else {
        return res.status(400).json({ error: 'Nothing to update' });
      }

      if (shouldBroadcast) {
        broadcast({ type: 'tree-changed', rootId, ticketId: req.params.id });
      }
      res.json(result || buildTreeResponse(rootId));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.delete('/tickets/:id', (req, res) => {
    try {
      const { rootId } = req.body;
      if (!rootId) return res.status(400).json({ error: 'rootId required' });
      const root = getRoot(rootId);
      const ticketId = req.params.id;

      markIgnore();
      if (ticketId === rootId) {
        deleteRoot(rootId);
        restartWatcher(broadcast);
        broadcast({ type: 'roots-changed' });
        return res.json({ deleted: true, unregistered: true });
      }

      deleteTicket(rootId, ticketId);
      broadcast({ type: 'tree-changed', rootId });
      res.json(buildTreeResponse(rootId));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/tickets/:id/content', (req, res) => {
    try {
      const { rootId } = req.query;
      if (!rootId) return res.status(400).json({ error: 'rootId required' });
      res.json(getTicketContent(rootId, req.params.id));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });

  router.put('/tickets/:id/content', (req, res) => {
    try {
      const { rootId, ...content } = req.body;
      if (!rootId) return res.status(400).json({ error: 'rootId required' });
      markIgnore();
      const result = setTicketContent(rootId, req.params.id, content);
      broadcast({ type: 'content-changed', rootId, ticketId: req.params.id });
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/roots/:id/dependencies', (req, res) => {
    try {
      res.json(getDependencies(req.params.id));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });

  router.post('/dependencies', (req, res) => {
    try {
      const { rootId, from, to, message } = req.body;
      if (!rootId || !from || !to) {
        return res.status(400).json({ error: 'rootId, from, to required' });
      }
      markIgnore();
      const deps = addDependency(rootId, from, to, message || '');
      broadcast({ type: 'deps-changed', rootId });
      res.json(deps);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.patch('/dependencies', (req, res) => {
    try {
      const { rootId, from, to, message } = req.body;
      if (!rootId || !from || !to) {
        return res.status(400).json({ error: 'rootId, from, to required' });
      }
      markIgnore();
      const deps = updateDependency(rootId, from, to, message);
      broadcast({ type: 'deps-changed', rootId });
      res.json(deps);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.delete('/dependencies', (req, res) => {
    try {
      const { rootId, from, to } = req.body;
      if (!rootId || !from || !to) {
        return res.status(400).json({ error: 'rootId, from, to required' });
      }
      markIgnore();
      const deps = removeDependency(rootId, from, to);
      broadcast({ type: 'deps-changed', rootId });
      res.json(deps);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/export', (req, res) => {
    try {
      const { rootId, targetPath } = req.body;
      if (!rootId || !targetPath) {
        return res.status(400).json({ error: 'rootId, targetPath required' });
      }
      scanRoot(getRoot(rootId), { repair: true });
      const result = exportProject(rootId, path.resolve(targetPath));
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/roots/:id/data', (req, res) => {
    try {
      res.json({ tree: scanDataTree(req.params.id) });
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });

  router.get('/roots/:id/data/file', (req, res) => {
    try {
      const fileId = req.query.id;
      if (!fileId) return res.status(400).json({ error: 'id required' });
      res.json(getDataFile(req.params.id, fileId));
    } catch (e) {
      res.status(404).json({ error: e.message });
    }
  });

  router.put('/roots/:id/data/file', (req, res) => {
    try {
      const { id: fileId, ...payload } = req.body;
      if (!fileId) return res.status(400).json({ error: 'id required' });
      markIgnore();
      const result = setDataFile(req.params.id, fileId, payload);
      broadcast({ type: 'data-changed', rootId: req.params.id, fileId });
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/import', (req, res) => {
    try {
      const { sourcePath, title } = req.body;
      if (!sourcePath) return res.status(400).json({ error: 'sourcePath required' });
      markIgnore();
      const result = importProject(path.resolve(sourcePath), title);
      restartWatcher(broadcast);
      broadcast({ type: 'roots-changed' });
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  return router;
}
