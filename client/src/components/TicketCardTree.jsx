import { memo } from 'react';
import TicketCard from './TicketCard.jsx';
import DependencyArrows from './DependencyArrows.jsx';
import { BOARD_H, BOARD_W, CARD_H, CARD_W, HEADER_H, INNER_PAD, SUMMARY_BAND_H } from '../constants.js';

function clampPosition(geom) {
  return {
    x: Math.max(INNER_PAD, geom.x),
    y: Math.max(INNER_PAD, geom.y),
    w: geom.w,
    h: geom.h,
  };
}

function isHiddenDeep(id, hiddenIds, ancestorHidden) {
  return ancestorHidden || hiddenIds.has(id);
}

function visibleChildren(node, hiddenIds) {
  return (node.children || []).filter((c) => !hiddenIds.has(c.id));
}

export function fitCardSize(node, draft, hiddenIds, cache) {
  if (cache?.has(node)) return cache.get(node);
  const kids = visibleChildren(node, hiddenIds);
  const extras = [];
  if (draft && draft.parentId === node.id) {
    extras.push({ x: draft.x, y: draft.y, w: CARD_W, h: CARD_H });
  }
  if (!kids.length && !extras.length) {
    const leaf = { w: CARD_W, h: CARD_H };
    cache?.set(node, leaf);
    return leaf;
  }

  let maxRight = INNER_PAD;
  let maxBottom = INNER_PAD;
  for (const child of kids) {
    const size = fitCardSize(child, draft, hiddenIds, cache);
    const x = child.geometry?.x ?? INNER_PAD;
    const y = child.geometry?.y ?? INNER_PAD;
    maxRight = Math.max(maxRight, x + size.w);
    maxBottom = Math.max(maxBottom, y + size.h);
  }
  for (const extra of extras) {
    maxRight = Math.max(maxRight, extra.x + extra.w);
    maxBottom = Math.max(maxBottom, extra.y + extra.h);
  }

  const result = {
    w: Math.max(CARD_W, maxRight + INNER_PAD),
    h: Math.max(CARD_H, HEADER_H + SUMMARY_BAND_H + maxBottom + INNER_PAD),
  };
  cache?.set(node, result);
  return result;
}

export function cardRectsInHost(host, draft, hiddenIds) {
  const cache = new WeakMap();
  const out = new Map();
  const walk = (node, origin) => {
    for (const child of visibleChildren(node, hiddenIds)) {
      const size = fitCardSize(child, draft, hiddenIds, cache);
      const x = origin.x + (child.geometry?.x ?? INNER_PAD);
      const y = origin.y + (child.geometry?.y ?? INNER_PAD);
      out.set(child.id, { x, y, w: size.w, h: size.h });
      walk(child, { x, y: y + HEADER_H + SUMMARY_BAND_H });
    }
  };
  walk(host, { x: 0, y: 0 });
  return out;
}

export function collectBoardRects(node, draft, hiddenIds) {
  const rects = [];
  for (const [id, box] of cardRectsInHost(node, draft, hiddenIds)) {
    rects.push({ id, ...box });
  }
  return rects;
}

export function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function keepInView(box, view, child, draft, selectedIds, selectedId) {
  if (!view) return true;
  return (
    rectsOverlap(box, view) ||
    draft?.parentId === child.id ||
    selectedIds?.has(child.id) ||
    selectedId === child.id
  );
}

function TicketCardTree({
  node,
  rootTree,
  dependencies = [],
  selectedId,
  selectedIds,
  dropTargetId,
  draft,
  hiddenIds = new Set(),
  ancestorHidden = false,
  dragEnabled = true,
  showDetail = true,
  showNested = true,
  view = null,
  nestOrigin = { x: 0, y: 0 },
  depsByHost = null,
  onSelect,
  onTitleChange,
  onGeometryChange,
  onGeometryFlush,
  onReparent,
  onConnectStart,
  onDragStart,
  onDragEnd,
  onAddChild,
  onContextMenu,
  onDraftCommit,
  onDraftCancel,
  parentBounds,
  colorHighlight = null,
  searchHits = null,
}) {
  const sizeCache = new WeakMap();
  const shared = {
    rootTree,
    dependencies,
    selectedId,
    selectedIds,
    dropTargetId,
    draft,
    hiddenIds,
    dragEnabled,
    showDetail,
    showNested,
    view,
    depsByHost,
    onSelect,
    onTitleChange,
    onGeometryChange,
    onGeometryFlush,
    onReparent,
    onConnectStart,
    onDragStart,
    onDragEnd,
    onAddChild,
    onContextMenu,
    onDraftCommit,
    onDraftCancel,
    colorHighlight,
    searchHits,
  };

  const localDeps = depsByHost?.get(node.id) || [];

  if (node.isRoot) {
    const kids = visibleChildren(node, hiddenIds);
    return (
      <>
        {kids.map((child) => {
          const size = fitCardSize(child, draft, hiddenIds, sizeCache);
          const box = {
            x: child.geometry?.x ?? INNER_PAD,
            y: child.geometry?.y ?? INNER_PAD,
            w: size.w,
            h: size.h,
          };
          if (!keepInView(box, view, child, draft, selectedIds, selectedId)) return null;
          return (
            <TicketCardTree
              key={child.id}
              node={child}
              ancestorHidden={false}
              nestOrigin={{ x: 0, y: 0 }}
              parentBounds={{ x: 0, y: 0, w: BOARD_W, h: BOARD_H }}
              {...shared}
            />
          );
        })}
        {draft && draft.parentId === node.id && (
          <TicketCard
            id="draft"
            title=""
            geometry={{ x: draft.x, y: draft.y, w: CARD_W, h: CARD_H }}
            selected
            draft
            onTitleCommit={(title) => onDraftCommit(draft.parentId, title, { x: draft.x, y: draft.y })}
            onTitleCancel={onDraftCancel}
            onMoveEnd={() => {}}
            showDetail={showDetail}
          />
        )}
      </>
    );
  }

  const hidden = isHiddenDeep(node.id, hiddenIds, ancestorHidden);
  if (hidden) return null;

  const size = fitCardSize(node, draft, hiddenIds, sizeCache);
  const geom = {
    x: node.geometry?.x ?? INNER_PAD,
    y: node.geometry?.y ?? INNER_PAD,
    w: size.w,
    h: size.h,
  };
  const kids = visibleChildren(node, hiddenIds);
  const hasNest = kids.length > 0 || (draft && draft.parentId === node.id);
  const selectedSet = selectedIds || (selectedId ? new Set([selectedId]) : null);
  const isSelected = selectedSet ? selectedSet.has(node.id) : selectedId === node.id;
  const isDropTarget = dropTargetId === node.id;
  const handleCount = selectedSet ? selectedSet.size : isSelected ? 1 : 0;
  const hostRects = showNested && localDeps.length > 0 ? cardRectsInHost(node, draft, hiddenIds) : null;

  return (
    <TicketCard
      id={node.id}
      title={node.title}
      geometry={geom}
      selected={isSelected}
      showHandles={isSelected && handleCount <= 1}
      dragEnabled={dragEnabled}
      dropTarget={isDropTarget}
      onSelect={() => onSelect(node.id)}
      onTitleChange={(title) => onTitleChange(node.id, title)}
      onMoveEnd={(g) => {
        const clamped = clampPosition({ ...g, w: geom.w, h: geom.h });
        onGeometryFlush(node.id, clamped);
      }}
      onDropTarget={(enter) => onReparent(enter ? node.id : null, 'hover')}
      onDrop={() => onReparent(node.id, 'drop')}
      onConnectStart={() => onConnectStart(node.id)}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onAddChild={onAddChild}
      onContextMenu={onContextMenu}
      summary={node.summary}
      summaryBand={hasNest}
      color={node.color || 'white'}
      colorDimmed={
        Boolean(colorHighlight && !colorHighlight.has(node.color || 'white')) ||
        Boolean(searchHits && !searchHits.has(node.id))
      }
      showDetail={showDetail}
    >
      {showNested && hostRects && (
        <DependencyArrows
          dependencies={localDeps}
          rects={hostRects}
          hostId={node.id}
          nested
        />
      )}
      {showNested &&
        kids.map((child) => {
          const childSize = fitCardSize(child, draft, hiddenIds, sizeCache);
          const childBox = {
            x: nestOrigin.x + geom.x + (child.geometry?.x ?? INNER_PAD),
            y: nestOrigin.y + geom.y + HEADER_H + SUMMARY_BAND_H + (child.geometry?.y ?? INNER_PAD),
            w: childSize.w,
            h: childSize.h,
          };
          if (!keepInView(childBox, view, child, draft, selectedIds, selectedId)) return null;
          return (
            <TicketCardTree
              key={child.id}
              node={child}
              ancestorHidden={hidden}
              nestOrigin={{
                x: nestOrigin.x + geom.x,
                y: nestOrigin.y + geom.y + HEADER_H + SUMMARY_BAND_H,
              }}
              parentBounds={{ x: 0, y: 0, w: geom.w, h: geom.h - HEADER_H }}
              {...shared}
            />
          );
        })}
      {showNested && draft && draft.parentId === node.id && (
        <TicketCard
          id="draft"
          title=""
          geometry={{ x: draft.x, y: draft.y, w: CARD_W, h: CARD_H }}
          selected
          draft
          onTitleCommit={(title) => onDraftCommit(draft.parentId, title, { x: draft.x, y: draft.y })}
          onTitleCancel={onDraftCancel}
          onMoveEnd={() => {}}
          showDetail={showDetail}
        />
      )}
    </TicketCard>
  );
}

export default memo(TicketCardTree);
export { clampPosition, INNER_PAD as PADDING };
