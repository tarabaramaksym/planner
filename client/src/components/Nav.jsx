import { useState } from 'react';
import FolderPicker from './FolderPicker.jsx';

function EyeIcon({ off }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      {off ? (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
          <path d="M9.9 5.2A9.8 9.8 0 0 1 12 5c5 0 9.3 3.1 11 7-0.5 1.1-1.2 2.1-2 3" />
          <path d="M6.1 6.1C4 7.6 2.3 9.6 1 12c1.7 3.9 6 7 11 7 1.3 0 2.6-.2 3.8-.6" />
        </>
      ) : (
        <>
          <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

function TreeNode({
  node,
  depth,
  selectedId,
  collapsedIds,
  hiddenIds,
  onSelect,
  onToggleCollapse,
  onToggleHidden,
  onAddChild,
  onContextMenu,
}) {
  if (node.isRoot) {
    return node.children.map((child) => (
      <TreeNode
        key={child.id}
        node={child}
        depth={0}
        selectedId={selectedId}
        collapsedIds={collapsedIds}
        hiddenIds={hiddenIds}
        onSelect={onSelect}
        onToggleCollapse={onToggleCollapse}
        onToggleHidden={onToggleHidden}
        onAddChild={onAddChild}
        onContextMenu={onContextMenu}
      />
    ));
  }

  const collapsed = collapsedIds.has(node.id);
  const hidden = hiddenIds.has(node.id);
  const hasChildren = node.children.length > 0;

  return (
    <div>
      <div
        className={`tree-item ${selectedId === node.id ? 'selected' : ''} ${hidden ? 'hidden' : ''}`}
        style={{ paddingLeft: 6 + depth * 12 }}
        onClick={() => onSelect(node.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          onSelect(node.id);
          onContextMenu(e, node.id);
        }}
      >
        <button
          type="button"
          className={`tree-chevron ${hasChildren ? '' : 'empty'}`}
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) onToggleCollapse(node.id);
          }}
        >
          {hasChildren ? (collapsed ? '▸' : '▾') : '·'}
        </button>
        <span className="tree-label">{node.title}</span>
        <button
          type="button"
          className="tree-icon-btn"
          title={hidden ? 'Show on canvas' : 'Hide on canvas'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleHidden(node.id);
          }}
        >
          <EyeIcon off={hidden} />
        </button>
        <button
          type="button"
          className="tree-icon-btn"
          title="Add child"
          onClick={(e) => {
            e.stopPropagation();
            onAddChild(node.id);
          }}
        >
          +
        </button>
      </div>
      {!collapsed &&
        node.children.map((child) => (
          <TreeNode
            key={child.id}
            node={child}
            depth={depth + 1}
            selectedId={selectedId}
            collapsedIds={collapsedIds}
            hiddenIds={hiddenIds}
            onSelect={onSelect}
            onToggleCollapse={onToggleCollapse}
            onToggleHidden={onToggleHidden}
            onAddChild={onAddChild}
            onContextMenu={onContextMenu}
          />
        ))}
    </div>
  );
}

function DataTreeNode({ node, depth, selectedId, collapsedIds, onSelect, onToggleCollapse }) {
  if (node.isRoot) {
    return (node.children || []).map((child) => (
      <DataTreeNode
        key={child.id}
        node={child}
        depth={0}
        selectedId={selectedId}
        collapsedIds={collapsedIds}
        onSelect={onSelect}
        onToggleCollapse={onToggleCollapse}
      />
    ));
  }

  const collapsed = collapsedIds.has(node.id);
  const isFolder = node.kind !== 'file';
  const hasChildren = isFolder && (node.children || []).length > 0;

  return (
    <div>
      <div
        className={`tree-item ${selectedId === node.id ? 'selected' : ''}`}
        style={{ paddingLeft: 6 + depth * 12 }}
        onClick={() => {
          if (isFolder && hasChildren) onToggleCollapse(node.id);
          onSelect(node.id);
        }}
      >
        <button
          type="button"
          className={`tree-chevron ${hasChildren ? '' : 'empty'}`}
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) onToggleCollapse(node.id);
          }}
        >
          {hasChildren ? (collapsed ? '▸' : '▾') : '·'}
        </button>
        <span className="tree-label">{node.title}</span>
      </div>
      {!collapsed &&
        hasChildren &&
        node.children.map((child) => (
          <DataTreeNode
            key={child.id}
            node={child}
            depth={depth + 1}
            selectedId={selectedId}
            collapsedIds={collapsedIds}
            onSelect={onSelect}
            onToggleCollapse={onToggleCollapse}
          />
        ))}
    </div>
  );
}

export default function Nav({
  mode,
  onModeChange,
  roots,
  activeRootId,
  tree,
  selectedId,
  collapsedIds,
  hiddenIds,
  dataTree,
  selectedDataId,
  dataCollapsedIds,
  onSelectRoot,
  onSelectTicket,
  onSelectData,
  onToggleDataCollapse,
  onCreateRoot,
  onStartDraft,
  onToggleCollapse,
  onToggleHidden,
  onOpenSettings,
  onContextMenu,
}) {
  const [newRootTitle, setNewRootTitle] = useState('');
  const [newRootPath, setNewRootPath] = useState('');
  const [showNewRoot, setShowNewRoot] = useState(false);
  const [showPicker, setShowPicker] = useState(false);

  const handleCreateRoot = () => {
    if (!newRootPath.trim()) return;
    onCreateRoot(newRootTitle.trim(), newRootPath.trim());
    setNewRootTitle('');
    setNewRootPath('');
    setShowNewRoot(false);
  };

  return (
    <aside className="panel panel-left">
      <div className="mode-tabs">
        <button
          type="button"
          className={`mode-tab ${mode === 'projects' ? 'active' : ''}`}
          onClick={() => onModeChange('projects')}
        >
          Projects
        </button>
        <button
          type="button"
          className={`mode-tab ${mode === 'data' ? 'active' : ''}`}
          onClick={() => onModeChange('data')}
        >
          Data
        </button>
      </div>
      <div className="panel-header">
        <span>{mode === 'data' ? 'Data' : 'Projects'}</span>
        <button className="btn btn-icon" onClick={() => setShowNewRoot(true)} title="New project">
          +
        </button>
      </div>
      <div className="panel-body">
        <ul className="nav-list">
          {roots.map((root) => (
            <li
              key={root.id}
              className={`nav-item ${activeRootId === root.id ? 'active' : ''}`}
              onClick={() => onSelectRoot(root.id)}
              title={root.target_path || root.folder_path}
            >
              <div>{root.title}</div>
            </li>
          ))}
        </ul>

        {mode === 'projects' && activeRootId && tree && (
          <>
            <div className="panel-header tree-header">
              <span>Tree</span>
              <button
                className="btn btn-icon"
                onClick={() => onStartDraft(activeRootId)}
                title="Add card"
              >
                +
              </button>
            </div>
            <TreeNode
              node={tree}
              depth={0}
              selectedId={selectedId}
              collapsedIds={collapsedIds}
              hiddenIds={hiddenIds}
              onSelect={onSelectTicket}
              onToggleCollapse={onToggleCollapse}
              onToggleHidden={onToggleHidden}
              onAddChild={onStartDraft}
              onContextMenu={onContextMenu}
            />
          </>
        )}

        {mode === 'data' && activeRootId && dataTree && (
          <>
            <div className="panel-header tree-header">
              <span>Files</span>
            </div>
            <DataTreeNode
              node={dataTree}
              depth={0}
              selectedId={selectedDataId}
              collapsedIds={dataCollapsedIds}
              onSelect={onSelectData}
              onToggleCollapse={onToggleDataCollapse}
            />
          </>
        )}

        {showNewRoot && (
          <div className="new-project-form">
            <label className="form-label">Title (optional)</label>
            <input
              value={newRootTitle}
              onChange={(e) => setNewRootTitle(e.target.value)}
              placeholder="Defaults to folder name"
              autoFocus
            />
            <label className="form-label">Target project folder</label>
            <div className="path-row">
              <input
                value={newRootPath}
                onChange={(e) => setNewRootPath(e.target.value)}
                placeholder="C:\Programming\my-app"
              />
              <button className="btn" type="button" onClick={() => setShowPicker(true)}>
                Browse
              </button>
            </div>
            <p className="form-hint">
              Cards are stored in a planner_workspace folder inside the folder you pick.
            </p>
            <div className="form-actions">
              <button className="btn btn-primary" onClick={handleCreateRoot}>
                Create
              </button>
              <button className="btn" onClick={() => setShowNewRoot(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="panel-footer">
        <button className="btn" style={{ width: '100%' }} onClick={onOpenSettings}>
          Settings
        </button>
      </div>
      {showPicker && (
        <FolderPicker
          onClose={() => setShowPicker(false)}
          onSelect={(p) => {
            setNewRootPath(p);
            setShowPicker(false);
          }}
        />
      )}
    </aside>
  );
}
