import { useRef, useState, useCallback } from 'react';
import TicketCardTree, { fitCardSize } from './TicketCardTree.jsx';
import DependencyArrows, { findLca } from './DependencyArrows.jsx';
import ContextMenu from './ContextMenu.jsx';
import { BOARD_H, BOARD_MARGIN, BOARD_W, CARD_GAP, INNER_PAD, REGION_LABEL_SCALE, SCALE_MAX, SCALE_MIN, TICKET_COLORS } from '../constants.js';

function findNode(tree, id) {
  if (!tree) return null;
  if (tree.id === id) return tree;
  for (const child of tree.children) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function updateNodeGeometry(tree, id, geometry) {
  if (tree.id === id) {
    return { ...tree, geometry };
  }
  return {
    ...tree,
    children: tree.children.map((c) => updateNodeGeometry(c, id, geometry)),
  };
}

function updateNodeSummary(tree, id, summary) {
  if (tree.id === id) return { ...tree, summary };
  return {
    ...tree,
    children: tree.children.map((c) => updateNodeSummary(c, id, summary)),
  };
}

function updateNodeColor(tree, id, color) {
  if (tree.id === id) return { ...tree, color };
  return {
    ...tree,
    children: tree.children.map((c) => updateNodeColor(c, id, color)),
  };
}

export function nextCardPosition(tree, parentId) {
  const parent = findNode(tree, parentId);
  const origin = parent?.isRoot ? BOARD_MARGIN : INNER_PAD;
  const kids = parent?.children || [];
  if (!kids.length) return { x: origin, y: origin };

  let bottom = origin;
  for (const child of kids) {
    const size = fitCardSize(child, null, new Set());
    const y = child.geometry?.y ?? origin;
    bottom = Math.max(bottom, y + size.h);
  }
  return { x: origin, y: bottom + CARD_GAP };
}

function RegionLabels({ tree, hiddenIds, draft, scale, onSelect, colorHighlight }) {
  const opacity = Math.min(1, Math.max(0, (REGION_LABEL_SCALE - scale) / 0.05));
  if (opacity <= 0) return null;

  const inv = 1 / scale;
  const kids = (tree.children || []).filter((c) => !hiddenIds.has(c.id));

  return (
    <div className="region-labels" style={{ opacity }}>
      {kids.map((child) => {
        const size = fitCardSize(child, draft, hiddenIds);
        const x = (child.geometry?.x ?? BOARD_MARGIN) + size.w / 2;
        const y = (child.geometry?.y ?? BOARD_MARGIN) + size.h / 2;
        const dimmed = colorHighlight && !colorHighlight.has(child.color || 'white');
        return (
          <div
            key={child.id}
            className="region-label-wrap"
            style={{
              left: x,
              top: y,
              transform: `scale(${inv})`,
            }}
          >
            <button
              type="button"
              className={`region-label${dimmed ? ' color-dimmed' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(child.id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {child.title}
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default function Canvas({
  tree,
  map,
  dependencies,
  selectedId,
  hiddenIds,
  draft,
  onSelect,
  onTitleChange,
  onGeometryChange,
  onGeometryFlush,
  onReparent,
  onCreateDependency,
  connectFromId,
  onConnectCancel,
  onConnectStart,
  draggingTicketId,
  onDragStart,
  onDragEnd,
  onStartDraft,
  onDraftCommit,
  onDraftCancel,
  onToggleHidden,
  onDeleteTicket,
  onNormalize,
  onColorChange,
}) {
  const wrapRef = useRef(null);
  const boardRef = useRef(null);
  const [pan, setPan] = useState({ x: 40, y: 40 });
  const [scale, setScale] = useState(1);
  const [panning, setPanning] = useState(false);
  const [dropTargetId, setDropTargetId] = useState(null);
  const [menu, setMenu] = useState(null);
  const [colorFilter, setColorFilter] = useState(() => new Set());
  const panStart = useRef(null);
  const panRef = useRef(pan);
  const scaleRef = useRef(scale);
  panRef.current = pan;
  scaleRef.current = scale;

  const toggleColorFilter = (id) => {
    setColorFilter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const colorHighlight =
    colorFilter.size > 0 && colorFilter.size < TICKET_COLORS.length ? colorFilter : null;

  const zoomTo = (nextScale, clientX, clientY) => {
    const current = scaleRef.current;
    const clamped = Math.min(SCALE_MAX, Math.max(SCALE_MIN, nextScale));
    if (clamped === current) return;
    const wrap = wrapRef.current;
    if (!wrap) {
      setScale(clamped);
      return;
    }
    const rect = wrap.getBoundingClientRect();
    const fx = clientX - rect.left;
    const fy = clientY - rect.top;
    const ratio = clamped / current;
    const { x, y } = panRef.current;
    setPan({
      x: fx - (fx - x) * ratio,
      y: fy - (fy - y) * ratio,
    });
    setScale(clamped);
  };

  const zoomAtCenter = (nextScale) => {
    const wrap = wrapRef.current;
    if (!wrap) {
      setScale(Math.min(SCALE_MAX, Math.max(SCALE_MIN, nextScale)));
      return;
    }
    const rect = wrap.getBoundingClientRect();
    zoomTo(nextScale, rect.left + rect.width / 2, rect.top + rect.height / 2);
  };

  const handleBoardContext = (e) => {
    if (e.target !== boardRef.current) return;
    e.preventDefault();
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: 'Add card',
          onClick: () => onStartDraft(tree.id),
        },
      ],
    });
  };
  const handleWheel = useCallback((e) => {
    e.preventDefault();
    const current = scaleRef.current;
    const speed = e.shiftKey ? 4 : 1;
    const delta = e.deltaY > 0 ? 0.9 ** speed : 1.1 ** speed;
    zoomTo(current * delta, e.clientX, e.clientY);
  }, []);

  const handlePointerDown = (e) => {
    if (e.button === 1 || (e.button === 0 && e.target === boardRef.current)) {
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      setPanning(true);
      panStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
    }
  };

  const handlePointerMove = (e) => {
    if (panning && panStart.current) {
      setPan({ x: e.clientX - panStart.current.x, y: e.clientY - panStart.current.y });
    }
  };

  const handlePointerUp = () => {
    setPanning(false);
    panStart.current = null;
  };

  const handleReparent = (targetId, action) => {
    if (action === 'hover') {
      setDropTargetId(targetId);
    } else if (action === 'drop' && draggingTicketId && targetId && draggingTicketId !== targetId) {
      onReparent(draggingTicketId, targetId);
      setDropTargetId(null);
      onDragEnd();
    }
  };

  const handleBoardClick = (e) => {
    if (e.target !== boardRef.current) return;
    if (connectFromId) {
      onConnectCancel();
      return;
    }
    onSelect(tree?.id || null);
  };

  const handleCardContext = (e, ticketId) => {
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: 'Add child', onClick: () => onStartDraft(ticketId) },
        {
          label: 'Color',
          swatches: true,
          value: findNode(tree, ticketId)?.color || 'white',
          onPick: (color) => onColorChange(ticketId, color),
        },
        {
          label: hiddenIds.has(ticketId) ? 'Show on canvas' : 'Hide on canvas',
          onClick: () => onToggleHidden(ticketId),
        },
        { label: 'Delete', danger: true, onClick: () => onDeleteTicket(ticketId) },
      ],
    });
  };

  if (!tree) {
    return (
      <div className="main">
        <div className="empty-state">Select or create a project</div>
      </div>
    );
  }

  return (
    <div className="main">
      <div className="toolbar">
        <span className="toolbar-title">{tree.title}</span>
        <div className="toolbar-colors">
          {TICKET_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`color-dot color-${c.id}${colorHighlight && colorFilter.has(c.id) ? ' active' : ''}${colorHighlight && !colorFilter.has(c.id) ? ' dimmed' : ''}`}
              title={c.label}
              onClick={() => toggleColorFilter(c.id)}
            />
          ))}
        </div>
        <button className="btn" onClick={() => onStartDraft(tree.id)}>
          Add card
        </button>
        <button className="btn" onClick={onNormalize}>
          Normalize
        </button>
        <button className="btn" onClick={() => zoomAtCenter(scale * 1.2)}>
          +
        </button>
        <button className="btn" onClick={() => zoomAtCenter(scale / 1.2)}>
          −
        </button>
        <button className="btn" onClick={() => { setScale(1); setPan({ x: 40, y: 40 }); }}>
          Reset
        </button>
        {connectFromId && (
          <span className="toolbar-hint">Click a card to connect · Esc cancels</span>
        )}
      </div>
      <div
        ref={wrapRef}
        className={`canvas-wrap ${panning ? 'panning' : ''}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        <div
          ref={boardRef}
          className="canvas-board"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
            width: BOARD_W,
            height: BOARD_H,
          }}
          onClick={handleBoardClick}
          onDoubleClick={(e) => {
            if (e.target === boardRef.current) {
              onStartDraft(tree.id);
            }
          }}
          onContextMenu={handleBoardContext}
        >
          <DependencyArrows
            dependencies={dependencies.filter((d) => findLca(tree, d.from, d.to)?.id === tree.id)}
            boardRef={boardRef}
            scale={scale}
            pan={pan}
            tree={tree}
            hostId={tree.id}
          />
          <TicketCardTree
            node={tree}
            rootTree={tree}
            dependencies={dependencies}
            boardRef={boardRef}
            pan={pan}
            selectedId={selectedId}
            dropTargetId={dropTargetId}
            draft={draft}
            hiddenIds={hiddenIds}
            onSelect={(id) => {
              if (connectFromId && id !== connectFromId) {
                onCreateDependency(connectFromId, id);
                onConnectCancel();
              } else {
                onSelect(id);
              }
            }}
            onTitleChange={onTitleChange}
            onGeometryChange={onGeometryChange}
            onGeometryFlush={onGeometryFlush}
            onReparent={handleReparent}
            onConnectStart={onConnectStart}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onAddChild={(id) => onStartDraft(id)}
            onContextMenu={handleCardContext}
            onDraftCommit={onDraftCommit}
            onDraftCancel={onDraftCancel}
            scale={scale}
            colorHighlight={colorHighlight}
          />
          <RegionLabels
            tree={tree}
            hiddenIds={hiddenIds}
            draft={draft}
            scale={scale}
            onSelect={onSelect}
            colorHighlight={colorHighlight}
          />
        </div>
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

export { findNode, updateNodeGeometry, updateNodeSummary, updateNodeColor };
