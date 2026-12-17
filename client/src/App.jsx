import { useCallback, useEffect, useRef, useState } from 'react';
import { api, connectWebSocket } from './api.js';
import Nav from './components/Nav.jsx';
import Canvas, { findNode, nextCardPosition, updateNodeGeometry, updateNodeSummary, updateNodeColor } from './components/Canvas.jsx';
import Inspector from './components/Inspector.jsx';
import DataWorkspace from './components/DataWorkspace.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import ContextMenu from './components/ContextMenu.jsx';
import { STORAGE_COLLAPSED, STORAGE_DATA_COLLAPSED, STORAGE_HIDDEN, STORAGE_MODE, STORAGE_ROOT } from './constants.js';
import { readIdSet, writeIdSet } from './storage.js';

function findDataNode(tree, id) {
  if (!tree || !id) return null;
  if (tree.id === id) return tree;
  for (const child of tree.children || []) {
    const found = findDataNode(child, id);
    if (found) return found;
  }
  return null;
}

export default function App() {
  const [roots, setRoots] = useState([]);
  const [activeRootId, setActiveRootId] = useState(() => localStorage.getItem(STORAGE_ROOT));
  const [appMode, setAppMode] = useState(() => localStorage.getItem(STORAGE_MODE) || 'projects');
  const [tree, setTree] = useState(null);
  const [dataTree, setDataTree] = useState(null);
  const [map, setMap] = useState({ tickets: {}, dependencies: [] });
  const [dependencies, setDependencies] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedDataId, setSelectedDataId] = useState(null);
  const [config, setConfig] = useState(null);
  const [error, setError] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [connectFromId, setConnectFromId] = useState(null);
  const [draggingTicketId, setDraggingTicketId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [collapsedIds, setCollapsedIds] = useState(() => new Set());
  const [hiddenIds, setHiddenIds] = useState(() => new Set());
  const [dataCollapsedIds, setDataCollapsedIds] = useState(() => new Set());
  const [dataReloadToken, setDataReloadToken] = useState(0);
  const [navMenu, setNavMenu] = useState(null);
  const treeReloadTimer = useRef(null);
  const dataReloadTimer = useRef(null);
  const activeRootIdRef = useRef(activeRootId);
  const draggingRef = useRef(draggingTicketId);
  const loadRootsRef = useRef(null);
  const loadTreeRef = useRef(null);
  const loadDataTreeRef = useRef(null);

  activeRootIdRef.current = activeRootId;
  draggingRef.current = draggingTicketId;

  const persistRoot = (id) => {
    setActiveRootId(id);
    if (id) localStorage.setItem(STORAGE_ROOT, id);
    else localStorage.removeItem(STORAGE_ROOT);
  };

  const persistMode = (mode) => {
    setAppMode(mode);
    localStorage.setItem(STORAGE_MODE, mode);
  };

  const loadRoots = useCallback(async () => {
    const data = await api.getRoots();
    setRoots(data);
    setActiveRootId((current) => {
      if (current && data.some((r) => r.id === current)) return current;
      const stored = localStorage.getItem(STORAGE_ROOT);
      if (stored && data.some((r) => r.id === stored)) return stored;
      const next = data[0]?.id || null;
      if (next) localStorage.setItem(STORAGE_ROOT, next);
      else localStorage.removeItem(STORAGE_ROOT);
      return next;
    });
  }, []);

  const loadTree = useCallback(async (rootId) => {
    if (!rootId) return;
    const data = await api.getTree(rootId);
    setTree(data.tree);
    setMap(data.map);
    setDependencies(data.map.dependencies || []);
  }, []);

  const loadDataTree = useCallback(async (rootId) => {
    if (!rootId) return;
    const data = await api.getDataTree(rootId);
    setDataTree(data.tree);
    setSelectedDataId((current) => (current && findDataNode(data.tree, current) ? current : null));
  }, []);

  loadRootsRef.current = loadRoots;
  loadTreeRef.current = loadTree;
  loadDataTreeRef.current = loadDataTree;

  const loadConfig = useCallback(async () => {
    const data = await api.getConfig();
    setConfig(data);
  }, []);

  useEffect(() => {
    loadConfig().catch((e) => setError(e.message));
    loadRoots().catch((e) => setError(e.message));
  }, [loadConfig, loadRoots]);

  useEffect(() => {
    if (activeRootId) {
      setCollapsedIds(readIdSet(STORAGE_COLLAPSED, activeRootId));
      setHiddenIds(readIdSet(STORAGE_HIDDEN, activeRootId));
      setDataCollapsedIds(readIdSet(STORAGE_DATA_COLLAPSED, activeRootId));
      setSelectedDataId(null);
      loadTree(activeRootId).catch((e) => setError(e.message));
      loadDataTree(activeRootId).catch((e) => setError(e.message));
    } else {
      setTree(null);
      setDataTree(null);
    }
  }, [activeRootId, loadTree, loadDataTree]);

  useEffect(() => {
    const sock = connectWebSocket((msg) => {
      if (msg.type === 'roots-changed') {
        loadRootsRef.current?.();
      }
      if (
        (msg.type === 'tree-changed' || msg.type === 'deps-changed' || msg.type === 'content-changed') &&
        msg.rootId === activeRootIdRef.current
      ) {
        if (draggingRef.current) return;
        clearTimeout(treeReloadTimer.current);
        treeReloadTimer.current = setTimeout(() => {
          loadTreeRef.current?.(activeRootIdRef.current);
        }, msg.external ? 400 : 0);
      }
      if (msg.type === 'data-changed' && msg.rootId === activeRootIdRef.current) {
        clearTimeout(dataReloadTimer.current);
        dataReloadTimer.current = setTimeout(() => {
          loadDataTreeRef.current?.(activeRootIdRef.current);
          if (msg.external) setDataReloadToken((n) => n + 1);
        }, msg.external ? 400 : 0);
      }
      if (msg.type === 'config') {
        setConfig({ port: msg.port });
      }
    });
    return () => {
      sock.close();
      clearTimeout(treeReloadTimer.current);
      clearTimeout(dataReloadTimer.current);
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setConnectFromId(null);
        setDraft(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selectedTicket = tree && selectedId ? findNode(tree, selectedId) : null;

  const handleCreateRoot = async (title, folderPath) => {
    try {
      const result = await api.createRoot(title, folderPath);
      await loadRoots();
      persistRoot(result.tree.id);
      setTree(result.tree);
      setMap(result.map);
      setDependencies(result.map.dependencies || []);
      loadDataTree(result.tree.id).catch((e) => setError(e.message));
    } catch (e) {
      setError(e.message);
    }
  };

  const startDraft = (parentId) => {
    if (!activeRootId) return;
    const pid = parentId || activeRootId;
    const pos = nextCardPosition(tree, pid);
    setDraft({ parentId: pid, x: pos.x, y: pos.y });
    setSelectedId(pid);
  };

  const handleDraftCommit = async (parentId, title, geometry) => {
    if (!activeRootId || !title?.trim()) {
      setDraft(null);
      return;
    }
    try {
      const result = await api.createTicket(activeRootId, parentId, title.trim(), geometry);
      setDraft(null);
      setTree(result.tree);
      setMap(result.map);
      setDependencies(result.map.dependencies || []);
      if (result.createdId) setSelectedId(result.createdId);
    } catch (e) {
      setDraft(null);
      setError(e.message);
    }
  };

  const handleTitleChange = async (ticketId, title) => {
    try {
      const result = await api.updateTicket(ticketId, { rootId: activeRootId, title });
      if (result.tree) {
        setTree(result.tree);
        setMap(result.map);
        setDependencies(result.map.dependencies || []);
      } else {
        await loadTree(activeRootId);
      }
    } catch (e) {
      setError(e.message);
    }
  };

  const handleGeometryChange = (ticketId, geometry, flush) => {
    setTree((prev) => updateNodeGeometry(prev, ticketId, geometry));
    if (flush) {
      api.updateTicket(ticketId, { rootId: activeRootId, geometry, flushToFile: true }).catch((e) =>
        setError(e.message)
      );
    } else {
      api
        .updateTicket(ticketId, { rootId: activeRootId, geometry, flushToFile: false })
        .catch(() => {});
    }
  };

  const handleGeometriesChange = (updates, flush) => {
    setTree((prev) => {
      let next = prev;
      for (const { id, geometry } of updates) {
        next = updateNodeGeometry(next, id, geometry);
      }
      return next;
    });
    if (!flush) return;
    for (const { id, geometry } of updates) {
      api.updateTicket(id, { rootId: activeRootId, geometry, flushToFile: true }).catch((e) =>
        setError(e.message)
      );
    }
  };

  const handleReparent = async (ticketId, newParentId) => {
    try {
      const result = await api.updateTicket(ticketId, {
        rootId: activeRootId,
        parentId: newParentId,
      });
      setTree(result.tree);
      setMap(result.map);
      setDependencies(result.map.dependencies || []);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleColorChange = async (ticketId, color) => {
    setTree((prev) => (prev ? updateNodeColor(prev, ticketId, color) : prev));
    try {
      const result = await api.updateTicket(ticketId, { rootId: activeRootId, color });
      if (result.tree) {
        setTree(result.tree);
        setMap(result.map);
        setDependencies(result.map.dependencies || []);
      }
    } catch (e) {
      setError(e.message);
    }
  };

  const handleContentSave = async (ticketId, content) => {
    await api.setContent(ticketId, { rootId: activeRootId, ...content });
    if (content.summary !== undefined) {
      setTree((prev) => (prev ? updateNodeSummary(prev, ticketId, content.summary || '') : prev));
    }
  };

  const handleDependencyUpdate = async (from, to, message) => {
    const deps = await api.updateDependency(activeRootId, from, to, message);
    setDependencies(deps);
    setMap((prev) => ({ ...prev, dependencies: deps }));
  };

  const handleDependencyRemove = async (from, to) => {
    const deps = await api.removeDependency(activeRootId, from, to);
    setDependencies(deps);
    setMap((prev) => ({ ...prev, dependencies: deps }));
  };

  const handleCreateDependency = async (from, to) => {
    try {
      const deps = await api.addDependency(activeRootId, from, to, '');
      setDependencies(deps);
      setMap((prev) => ({ ...prev, dependencies: deps }));
      setSelectedId(from);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleNormalize = async () => {
    if (!activeRootId) return;
    try {
      const result = await api.normalize(activeRootId);
      setTree(result.tree);
      setMap(result.map);
      setDependencies(result.map.dependencies || []);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleDeleteTicket = async (ticketId) => {
    try {
      if (ticketId === activeRootId) {
        await api.deleteTicket(ticketId, activeRootId);
        persistRoot(null);
        setTree(null);
        await loadRoots();
      } else {
        const result = await api.deleteTicket(ticketId, activeRootId);
        setTree(result.tree);
        setMap(result.map);
        setDependencies(result.map.dependencies || []);
      }
      setSelectedId(null);
    } catch (e) {
      setError(e.message);
    }
  };

  const toggleCollapsed = (id) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (activeRootId) writeIdSet(STORAGE_COLLAPSED, activeRootId, next);
      return next;
    });
  };

  const toggleHidden = (id) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (activeRootId) writeIdSet(STORAGE_HIDDEN, activeRootId, next);
      return next;
    });
  };

  const toggleDataCollapsed = (id) => {
    setDataCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (activeRootId) writeIdSet(STORAGE_DATA_COLLAPSED, activeRootId, next);
      return next;
    });
  };

  const selectedDataNode = dataTree && selectedDataId ? findDataNode(dataTree, selectedDataId) : null;

  return (
    <div className={`app ${appMode === 'data' ? 'data-mode' : ''}`}>
      <Nav
        mode={appMode}
        onModeChange={persistMode}
        roots={roots}
        activeRootId={activeRootId}
        tree={tree}
        selectedId={selectedId}
        collapsedIds={collapsedIds}
        hiddenIds={hiddenIds}
        dataTree={dataTree}
        selectedDataId={selectedDataId}
        dataCollapsedIds={dataCollapsedIds}
        onSelectRoot={(id) => {
          persistRoot(id);
          setSelectedId(id);
          setDraft(null);
        }}
        onSelectTicket={setSelectedId}
        onSelectData={setSelectedDataId}
        onToggleDataCollapse={toggleDataCollapsed}
        onCreateRoot={handleCreateRoot}
        onStartDraft={startDraft}
        onToggleCollapse={toggleCollapsed}
        onToggleHidden={toggleHidden}
        onOpenSettings={() => setShowSettings(true)}
        onContextMenu={(e, ticketId) => {
          setNavMenu({
            x: e.clientX,
            y: e.clientY,
            ticketId,
          });
        }}
      />
      {error && (
        <div className="error-banner">
          {error}
          <button className="btn" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {appMode === 'data' ? (
        <DataWorkspace
          rootId={activeRootId}
          selectedNode={selectedDataNode}
          reloadToken={dataReloadToken}
          onError={setError}
        />
      ) : (
        <>
          <Canvas
            tree={tree}
            map={map}
            dependencies={dependencies}
            selectedId={selectedId}
            hiddenIds={hiddenIds}
            draft={draft}
            onSelect={setSelectedId}
            onTitleChange={handleTitleChange}
            onGeometryChange={handleGeometryChange}
            onGeometriesChange={handleGeometriesChange}
            onGeometryFlush={(id, g) => handleGeometryChange(id, g, true)}
            onReparent={handleReparent}
            onCreateDependency={handleCreateDependency}
            connectFromId={connectFromId}
            onConnectCancel={() => setConnectFromId(null)}
            onConnectStart={setConnectFromId}
            draggingTicketId={draggingTicketId}
            onDragStart={setDraggingTicketId}
            onDragEnd={() => setDraggingTicketId(null)}
            onStartDraft={startDraft}
            onDraftCommit={handleDraftCommit}
            onDraftCancel={() => setDraft(null)}
            onToggleHidden={toggleHidden}
            onDeleteTicket={handleDeleteTicket}
            onNormalize={handleNormalize}
            onColorChange={handleColorChange}
          />
          <Inspector
            selectedTicket={selectedTicket}
            rootId={activeRootId}
            map={map}
            dependencies={dependencies}
            onContentSave={handleContentSave}
            onDependencyUpdate={handleDependencyUpdate}
            onDependencyRemove={handleDependencyRemove}
            onAddTicket={startDraft}
            onDeleteTicket={handleDeleteTicket}
            onColorChange={handleColorChange}
          />
        </>
      )}
      {showSettings && (
        <SettingsModal
          activeRootId={activeRootId}
          roots={roots}
          onClose={() => setShowSettings(false)}
          onExport={(rootId, targetPath) => api.exportProject(rootId, targetPath)}
          onImport={async (sourcePath, title) => {
            const result = await api.importProject(sourcePath, title);
            await loadRoots();
            persistRoot(result.tree.id);
          }}
        />
      )}
      {navMenu && (
        <ContextMenu
          x={navMenu.x}
          y={navMenu.y}
          items={[
            { label: 'Add child', onClick: () => startDraft(navMenu.ticketId) },
            ...(navMenu.ticketId !== tree?.id
              ? [
                  {
                    label: 'Color',
                    swatches: true,
                    value: findNode(tree, navMenu.ticketId)?.color || 'white',
                    onPick: (color) => handleColorChange(navMenu.ticketId, color),
                  },
                ]
              : []),
            {
              label: hiddenIds.has(navMenu.ticketId) ? 'Show on canvas' : 'Hide on canvas',
              onClick: () => toggleHidden(navMenu.ticketId),
            },
            { label: 'Delete', danger: true, onClick: () => handleDeleteTicket(navMenu.ticketId) },
          ]}
          onClose={() => setNavMenu(null)}
        />
      )}
    </div>
  );
}
