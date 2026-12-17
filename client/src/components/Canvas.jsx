import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import TicketCardTree, { cardRectsInHost, collectBoardRects, fitCardSize, rectsOverlap } from './TicketCardTree.jsx';
import DependencyArrows, { groupDepsByHost } from './DependencyArrows.jsx';
import ContextMenu from './ContextMenu.jsx';
import { CanvasScaleContext } from '../canvas-scale.js';
import { BOARD_H, BOARD_MARGIN, BOARD_W, CARD_GAP, DETAIL_SCALE, INNER_PAD, REGION_LABEL_SCALE, SCALE_MAX, SCALE_MIN, TICKET_COLORS } from '../constants.js';

const EMPTY_IDS = new Set();

function ArmIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12" />
      <path d="M11 11.5V5.5a1.5 1.5 0 0 1 3 0V12" />
      <path d="M14 12V7.5a1.5 1.5 0 0 1 3 0V14" />
      <path d="M5 13.5V12a1.5 1.5 0 0 1 3 0v4" />
      <path d="M17 14c0 4-2.2 7-6.2 7-3.3 0-5.8-2-6.8-5.2L3 13" />
    </svg>
  );
}

function CursorIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M5.2 3.3a1 1 0 0 1 1.05-.15l13 6.2a1 1 0 0 1-.08 1.86l-5.22 1.6-1.6 5.22a1 1 0 0 1-1.86.08l-6.2-13A1 1 0 0 1 5.2 3.3z" />
    </svg>
  );
}

function buildParentMap(node, map = new Map()) {
  for (const child of node.children || []) {
    map.set(child.id, node.id);
    buildParentMap(child, map);
  }
  return map;
}

function collectLocalGeoms(node, hiddenIds, draft, out = []) {
  for (const child of (node.children || []).filter((c) => !hiddenIds.has(c.id))) {
    const size = fitCardSize(child, draft, hiddenIds);
    out.push({
      id: child.id,
      x: child.geometry?.x ?? INNER_PAD,
      y: child.geometry?.y ?? INNER_PAD,
      w: size.w,
      h: size.h,
    });
    collectLocalGeoms(child, hiddenIds, draft, out);
  }
  return out;
}

function filterMoveRoots(ids, parentMap) {
  const set = new Set(ids);
  return ids.filter((id) => {
    let parent = parentMap.get(id);
    while (parent) {
      if (set.has(parent)) return false;
      parent = parentMap.get(parent);
    }
    return true;
  });
}

function normalizeClientRect(x0, y0, x1, y1) {
  const left = Math.min(x0, x1);
  const top = Math.min(y0, y1);
  const right = Math.max(x0, x1);
  const bottom = Math.max(y0, y1);
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function clientToBoard(clientX, clientY, wrapEl, pan, scale) {
  const r = wrapEl.getBoundingClientRect();
  return {
    x: (clientX - r.left - pan.x) / scale,
    y: (clientY - r.top - pan.y) / scale,
  };
}

function idsFullyInsideBoard(tree, hiddenIds, draft, rect) {
  if (!tree || rect.width < 1 || rect.height < 1) return [];
  const ids = [];
  for (const box of collectBoardRects(tree, draft, hiddenIds)) {
    if (
      box.x >= rect.left - 1 &&
      box.y >= rect.top - 1 &&
      box.x + box.w <= rect.right + 1 &&
      box.y + box.h <= rect.bottom + 1
    ) {
      ids.push(box.id);
    }
  }
  return ids;
}

function setCardLift(boardEl, ids, dx, dy) {
  if (!boardEl) return;
  const clear = dx === 0 && dy === 0;
  for (const id of ids) {
    const el = boardEl.querySelector(`[data-ticket-id="${id}"]`);
    if (!el) continue;
    if (clear) {
      el.style.transform = '';
      el.classList.remove('lifting');
    } else {
      el.style.transform = `translate(${dx}px, ${dy}px)`;
      el.classList.add('lifting');
    }
  }
}

function marqueeOverlayStyle(marquee, wrapEl) {
  if (!marquee || !wrapEl) return null;
  const wrap = wrapEl.getBoundingClientRect();
  return {
    left: Math.min(marquee.x0, marquee.x1) - wrap.left,
    top: Math.min(marquee.y0, marquee.y1) - wrap.top,
    width: Math.abs(marquee.x1 - marquee.x0),
    height: Math.abs(marquee.y1 - marquee.y0),
  };
}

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
  if (tree.id === id) return { ...tree, geometry };
  let changed = false;
  const children = tree.children.map((child) => {
    const next = updateNodeGeometry(child, id, geometry);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...tree, children } : tree;
}

function updateNodeSummary(tree, id, summary) {
  if (tree.id === id) return { ...tree, summary };
  let changed = false;
  const children = tree.children.map((child) => {
    const next = updateNodeSummary(child, id, summary);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...tree, children } : tree;
}

function updateNodeColor(tree, id, color) {
  if (tree.id === id) return { ...tree, color };
  let changed = false;
  const children = tree.children.map((child) => {
    const next = updateNodeColor(child, id, color);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...tree, children } : tree;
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

function collectSearchHits(node, query, out = new Set()) {
  if (!node) return out;
  const q = query.trim().toLowerCase();
  if (!q) return out;
  if (!node.isRoot) {
    const title = (node.title || '').toLowerCase();
    const summary = (node.summary || '').toLowerCase();
    if (title.includes(q) || summary.includes(q)) out.add(node.id);
  }
  for (const child of node.children || []) collectSearchHits(child, query, out);
  return out;
}

function cardIsDimmed(node, colorHighlight, searchHits) {
  if (colorHighlight && !colorHighlight.has(node.color || 'white')) return true;
  if (searchHits && !searchHits.has(node.id)) return true;
  return false;
}

function RegionLabels({ tree, hiddenIds, draft, scale, view, onSelect, colorHighlight, searchHits }) {
  const opacity = Math.min(1, Math.max(0, (REGION_LABEL_SCALE - scale) / 0.05));
  if (opacity <= 0) return null;

  const inv = 1 / scale;
  const cache = new WeakMap();
  const kids = (tree.children || []).filter((c) => !hiddenIds.has(c.id));

  return (
    <div className="region-labels" style={{ opacity }}>
      {kids.map((child) => {
        const size = fitCardSize(child, draft, hiddenIds, cache);
        const x = (child.geometry?.x ?? BOARD_MARGIN) + size.w / 2;
        const y = (child.geometry?.y ?? BOARD_MARGIN) + size.h / 2;
        if (view && !rectsOverlap({ x: x - size.w / 2, y: y - size.h / 2, w: size.w, h: size.h }, view)) {
          return null;
        }
        const dimmed = cardIsDimmed(child, colorHighlight, searchHits);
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
  onGeometriesChange,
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
  const [searchQuery, setSearchQuery] = useState('');
  const [canvasTool, setCanvasTool] = useState('arm');
  const [marquee, setMarquee] = useState(null);
  const [multiSelectedIds, setMultiSelectedIds] = useState(() => new Set());
  const [movingSelection, setMovingSelection] = useState(false);
  const panStart = useRef(null);
  const panRef = useRef(pan);
  const scaleRef = useRef(scale);
  const marqueeRef = useRef(null);
  const groupDragRef = useRef(null);
  const skipClickRef = useRef(false);
  const [viewSize, setViewSize] = useState({ w: 0, h: 0 });
  panRef.current = pan;
  scaleRef.current = scale;

  useEffect(() => {
    if (canvasTool !== 'cursor') return;
    if (selectedId && tree && selectedId !== tree.id) {
      setMultiSelectedIds((prev) => (prev.has(selectedId) ? prev : new Set([selectedId])));
    }
  }, [selectedId, canvasTool, tree?.id]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setViewSize({ w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tree?.id]);

  const selectedIds = useMemo(() => {
    if (canvasTool === 'cursor' && multiSelectedIds.size > 0) return multiSelectedIds;
    if (selectedId && tree && selectedId !== tree.id) return new Set([selectedId]);
    return EMPTY_IDS;
  }, [canvasTool, multiSelectedIds, selectedId, tree]);

  const boardRects = useMemo(
    () => (tree ? cardRectsInHost(tree, draft, hiddenIds) : new Map()),
    [tree, draft, hiddenIds]
  );

  const depsByHost = useMemo(
    () => (tree ? groupDepsByHost(tree, dependencies) : new Map()),
    [tree, dependencies]
  );
  const rootDeps = depsByHost.get(tree?.id) || [];

  const showDetail = scale >= DETAIL_SCALE;
  const view = useMemo(() => {
    if (!viewSize.w || !viewSize.h) return null;
    const padX = viewSize.w / scale;
    const padY = viewSize.h / scale;
    return {
      x: -pan.x / scale - padX * 0.35,
      y: -pan.y / scale - padY * 0.35,
      w: viewSize.w / scale + padX * 0.7,
      h: viewSize.h / scale + padY * 0.7,
    };
  }, [pan, scale, viewSize]);

  const selectTicket = useCallback(
    (id) => {
      if (connectFromId && id !== connectFromId) {
        onCreateDependency(connectFromId, id);
        onConnectCancel();
        return;
      }
      if (canvasTool === 'cursor') {
        if (id && tree && id !== tree.id) setMultiSelectedIds(new Set([id]));
        else setMultiSelectedIds(new Set());
      }
      onSelect(id);
    },
    [connectFromId, canvasTool, tree, onCreateDependency, onConnectCancel, onSelect]
  );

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
  const searchHits = useMemo(() => {
    const q = searchQuery.trim();
    if (!q || !tree) return null;
    return collectSearchHits(tree, q);
  }, [tree, searchQuery]);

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
    if (e.button === 1 || (e.button === 0 && canvasTool === 'arm' && e.target === boardRef.current)) {
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      setPanning(true);
      panStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
      return;
    }

    if (canvasTool !== 'cursor' || e.button !== 0) return;
    if (e.target.closest('.no-drag') || e.target.closest('.region-label')) return;

    const ticketId = e.target.closest('[data-ticket-id]')?.getAttribute('data-ticket-id');
    const validTicket = ticketId && ticketId !== 'draft' ? ticketId : null;

    if (connectFromId) {
      if (validTicket && validTicket !== connectFromId) {
        onCreateDependency(connectFromId, validTicket);
        onConnectCancel();
      } else if (!validTicket) {
        onConnectCancel();
      }
      return;
    }

    e.preventDefault();
    window.getSelection()?.removeAllRanges();
    wrapRef.current?.setPointerCapture?.(e.pointerId);

    if (validTicket && multiSelectedIds.has(validTicket)) {
      const parentMap = buildParentMap(tree);
      const geomMap = new Map(collectLocalGeoms(tree, hiddenIds, draft).map((g) => [g.id, g]));
      const roots = filterMoveRoots([...multiSelectedIds], parentMap);
      groupDragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        items: roots.map((id) => ({ id, orig: geomMap.get(id) })).filter((item) => item.orig),
      };
      onDragStart(roots[0] || validTicket);
      setMovingSelection(true);
      return;
    }

    marqueeRef.current = {
      x0: e.clientX,
      y0: e.clientY,
      x1: e.clientX,
      y1: e.clientY,
      ticketId: validTicket,
      moved: false,
    };
    setMarquee({ x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY });
  };

  const handlePointerMove = (e) => {
    if (groupDragRef.current) {
      const drag = groupDragRef.current;
      const s = scaleRef.current;
      let dx = (e.clientX - drag.startX) / s;
      let dy = (e.clientY - drag.startY) / s;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      drag.moved = true;
      skipClickRef.current = true;
      for (const item of drag.items) {
        dx = Math.max(dx, INNER_PAD - item.orig.x);
        dy = Math.max(dy, INNER_PAD - item.orig.y);
      }
      drag.dx = dx;
      drag.dy = dy;
      setCardLift(
        boardRef.current,
        drag.items.map((item) => item.id),
        dx,
        dy
      );
      return;
    }

    if (marqueeRef.current) {
      const current = marqueeRef.current;
      current.x1 = e.clientX;
      current.y1 = e.clientY;
      const screenDx = e.clientX - current.x0;
      const screenDy = e.clientY - current.y0;
      if (!current.moved && Math.abs(screenDx) + Math.abs(screenDy) < 4) {
        setMarquee({ x0: current.x0, y0: current.y0, x1: current.x1, y1: current.y1 });
        return;
      }
      current.moved = true;
      skipClickRef.current = true;
      const wrap = wrapRef.current;
      const a = clientToBoard(current.x0, current.y0, wrap, panRef.current, scaleRef.current);
      const b = clientToBoard(current.x1, current.y1, wrap, panRef.current, scaleRef.current);
      const rect = normalizeClientRect(a.x, a.y, b.x, b.y);
      setMarquee({ x0: current.x0, y0: current.y0, x1: current.x1, y1: current.y1 });
      setMultiSelectedIds(new Set(idsFullyInsideBoard(tree, hiddenIds, draft, rect)));
      return;
    }

    if (panning && panStart.current) {
      setPan({ x: e.clientX - panStart.current.x, y: e.clientY - panStart.current.y });
    }
  };

  const handlePointerUp = (e) => {
    if (groupDragRef.current) {
      const drag = groupDragRef.current;
      groupDragRef.current = null;
      setMovingSelection(false);
      if (drag.moved) {
        const dx = drag.dx || 0;
        const dy = drag.dy || 0;
        onGeometriesChange(
          drag.items.map((item) => ({
            id: item.id,
            geometry: {
              x: item.orig.x + dx,
              y: item.orig.y + dy,
              w: item.orig.w,
              h: item.orig.h,
            },
          })),
          true
        );
      }
      onDragEnd();
      if (drag.moved) {
        skipClickRef.current = true;
        window.setTimeout(() => {
          skipClickRef.current = false;
        }, 0);
      }
      return;
    }

    if (marqueeRef.current) {
      const current = marqueeRef.current;
      marqueeRef.current = null;
      setMarquee(null);
      if (!current.moved) {
        if (current.ticketId) {
          setMultiSelectedIds(new Set([current.ticketId]));
          onSelect(current.ticketId);
        } else {
          setMultiSelectedIds(new Set());
          onSelect(tree?.id || null);
        }
      } else {
        const wrap = wrapRef.current;
        const a = clientToBoard(current.x0, current.y0, wrap, panRef.current, scaleRef.current);
        const b = clientToBoard(current.x1, current.y1, wrap, panRef.current, scaleRef.current);
        const rect = normalizeClientRect(a.x, a.y, b.x, b.y);
        const ids = idsFullyInsideBoard(tree, hiddenIds, draft, rect);
        setMultiSelectedIds(new Set(ids));
        onSelect(ids[0] || tree?.id || null);
        skipClickRef.current = true;
        window.setTimeout(() => {
          skipClickRef.current = false;
        }, 0);
      }
      return;
    }

    setPanning(false);
    panStart.current = null;
  };

  const handlePointerLeave = () => {
    if (marqueeRef.current || groupDragRef.current) return;
    setPanning(false);
    panStart.current = null;
  };

  const handleReparent = useCallback(
    (targetId, action) => {
      if (action === 'hover') {
        setDropTargetId(targetId);
      } else if (action === 'drop' && draggingTicketId && targetId && draggingTicketId !== targetId) {
        onReparent(draggingTicketId, targetId);
        setDropTargetId(null);
        onDragEnd();
      }
    },
    [draggingTicketId, onReparent, onDragEnd]
  );

  const handleCardContext = useCallback(
    (e, ticketId) => {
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
    },
    [tree, hiddenIds, onStartDraft, onColorChange, onToggleHidden, onDeleteTicket]
  );

  const handleBoardClick = (e) => {
    if (skipClickRef.current) {
      skipClickRef.current = false;
      return;
    }
    if (e.target !== boardRef.current) return;
    if (connectFromId) {
      onConnectCancel();
      return;
    }
    setMultiSelectedIds(new Set());
    onSelect(tree?.id || null);
  };

  if (!tree) {
    return (
      <div className="main">
        <div className="empty-state">Select or create a project</div>
      </div>
    );
  }

  const marqueeStyle = marqueeOverlayStyle(marquee, wrapRef.current);

  return (
    <CanvasScaleContext.Provider value={scaleRef}>
    <div className="main">
      <div className="toolbar">
        <div className="toolbar-heading">
          <span className="toolbar-title">{tree.title}</span>
          <div className="toolbar-tools" role="group" aria-label="Canvas tools">
            <button
              type="button"
              className={`tool-btn${canvasTool === 'arm' ? ' active' : ''}`}
              title="Arm"
              aria-pressed={canvasTool === 'arm'}
              onClick={() => {
                setCanvasTool('arm');
                setMarquee(null);
                marqueeRef.current = null;
              }}
            >
              <ArmIcon />
            </button>
            <button
              type="button"
              className={`tool-btn${canvasTool === 'cursor' ? ' active' : ''}`}
              title="Cursor"
              aria-pressed={canvasTool === 'cursor'}
              onClick={() => {
                setCanvasTool('cursor');
                if (selectedId && selectedId !== tree.id) {
                  setMultiSelectedIds(new Set([selectedId]));
                }
              }}
            >
              <CursorIcon />
            </button>
          </div>
        </div>
        <input
          className="toolbar-search"
          type="search"
          placeholder="Search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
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
        className={`canvas-wrap ${panning ? 'panning' : ''} ${movingSelection ? 'moving-selection' : ''} ${canvasTool === 'cursor' ? 'tool-cursor' : 'tool-arm'}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
      >
        <div
          ref={boardRef}
          className={`canvas-board${showDetail ? '' : ' lod-far'}`}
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
            dependencies={rootDeps}
            rects={boardRects}
            hostId={tree.id}
          />
          <TicketCardTree
            node={tree}
            rootTree={tree}
            dependencies={dependencies}
            selectedId={selectedId}
            selectedIds={selectedIds}
            dropTargetId={dropTargetId}
            draft={draft}
            hiddenIds={hiddenIds}
            dragEnabled={canvasTool === 'arm'}
            showDetail={showDetail}
            view={view}
            depsByHost={depsByHost}
            onSelect={selectTicket}
            onTitleChange={onTitleChange}
            onGeometryChange={onGeometryChange}
            onGeometryFlush={onGeometryFlush}
            onReparent={handleReparent}
            onConnectStart={onConnectStart}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onAddChild={onStartDraft}
            onContextMenu={handleCardContext}
            onDraftCommit={onDraftCommit}
            onDraftCancel={onDraftCancel}
            colorHighlight={colorHighlight}
            searchHits={searchHits}
          />
          <RegionLabels
            tree={tree}
            hiddenIds={hiddenIds}
            draft={draft}
            scale={scale}
            view={view}
            onSelect={selectTicket}
            colorHighlight={colorHighlight}
            searchHits={searchHits}
          />
        </div>
        {marqueeStyle && (marqueeStyle.width > 2 || marqueeStyle.height > 2) && (
          <div className="marquee-rect" style={marqueeStyle} />
        )}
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
    </CanvasScaleContext.Provider>
  );
}

export { findNode, updateNodeGeometry, updateNodeSummary, updateNodeColor };
