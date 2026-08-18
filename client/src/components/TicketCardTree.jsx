import TicketCard from './TicketCard.jsx';
import DependencyArrows, { findLca } from './DependencyArrows.jsx';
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

export function fitCardSize(node, draft, hiddenIds) {
  const kids = visibleChildren(node, hiddenIds);
  const extras = [];
  if (draft && draft.parentId === node.id) {
    extras.push({ x: draft.x, y: draft.y, w: CARD_W, h: CARD_H });
  }
  if (!kids.length && !extras.length) {
    return { w: CARD_W, h: CARD_H };
  }

  let maxRight = INNER_PAD;
  let maxBottom = INNER_PAD;
  for (const child of kids) {
    const size = fitCardSize(child, draft, hiddenIds);
    const x = child.geometry?.x ?? INNER_PAD;
    const y = child.geometry?.y ?? INNER_PAD;
    maxRight = Math.max(maxRight, x + size.w);
    maxBottom = Math.max(maxBottom, y + size.h);
  }
  for (const extra of extras) {
    maxRight = Math.max(maxRight, extra.x + extra.w);
    maxBottom = Math.max(maxBottom, extra.y + extra.h);
  }

  return {
    w: Math.max(CARD_W, maxRight + INNER_PAD),
    h: Math.max(CARD_H, HEADER_H + SUMMARY_BAND_H + maxBottom + INNER_PAD),
  };
}

export default function TicketCardTree({
  node,
  rootTree,
  dependencies = [],
  boardRef,
  pan,
  selectedId,
  dropTargetId,
  draft,
  hiddenIds = new Set(),
  ancestorHidden = false,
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
  scale,
  colorHighlight = null,
}) {
  const shared = {
    rootTree,
    dependencies,
    boardRef,
    pan,
    selectedId,
    dropTargetId,
    draft,
    hiddenIds,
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
    scale,
    colorHighlight,
  };

  const localDeps = dependencies.filter(
    (d) => findLca(rootTree, d.from, d.to)?.id === node.id
  );

  if (node.isRoot) {
    return (
      <>
        {visibleChildren(node, hiddenIds).map((child) => (
          <TicketCardTree
            key={child.id}
            node={child}
            ancestorHidden={false}
            parentBounds={{ x: 0, y: 0, w: BOARD_W, h: BOARD_H }}
            {...shared}
          />
        ))}
        {draft && draft.parentId === node.id && (
          <TicketCard
            id="draft"
            title=""
            geometry={{ x: draft.x, y: draft.y, w: CARD_W, h: CARD_H }}
            selected
            draft
            onTitleCommit={(title) => onDraftCommit(draft.parentId, title, { x: draft.x, y: draft.y })}
            onTitleCancel={onDraftCancel}
            onMove={() => {}}
            onMoveEnd={() => {}}
            scale={scale}
          />
        )}
      </>
    );
  }

  const hidden = isHiddenDeep(node.id, hiddenIds, ancestorHidden);
  if (hidden) return null;

  const size = fitCardSize(node, draft, hiddenIds);
  const geom = {
    x: node.geometry?.x ?? INNER_PAD,
    y: node.geometry?.y ?? INNER_PAD,
    w: size.w,
    h: size.h,
  };
  const kids = visibleChildren(node, hiddenIds);
  const hasNest = kids.length > 0 || (draft && draft.parentId === node.id);
  const isSelected = selectedId === node.id;
  const isDropTarget = dropTargetId === node.id;

  return (
    <TicketCard
      id={node.id}
      title={node.title}
      geometry={geom}
      selected={isSelected}
      dropTarget={isDropTarget}
      onSelect={() => onSelect(node.id)}
      onTitleChange={(title) => onTitleChange(node.id, title)}
      onMove={(g) => {
        const clamped = clampPosition({ ...g, w: geom.w, h: geom.h });
        onGeometryChange(node.id, clamped, false);
      }}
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
      scale={scale}
      summary={node.summary}
      summaryBand={hasNest}
      color={node.color || 'white'}
      colorDimmed={Boolean(colorHighlight && !colorHighlight.has(node.color || 'white'))}
    >
      {boardRef && localDeps.length > 0 && (
        <DependencyArrows
          dependencies={localDeps}
          boardRef={boardRef}
          scale={scale}
          pan={pan}
          tree={rootTree}
          hostId={node.id}
          nested
        />
      )}
      {kids.map((child) => (
        <TicketCardTree
          key={child.id}
          node={child}
          ancestorHidden={hidden}
          parentBounds={{ x: 0, y: 0, w: geom.w, h: geom.h - HEADER_H }}
          {...shared}
        />
      ))}
      {draft && draft.parentId === node.id && (
        <TicketCard
          id="draft"
          title=""
          geometry={{ x: draft.x, y: draft.y, w: CARD_W, h: CARD_H }}
          selected
          draft
          onTitleCommit={(title) => onDraftCommit(draft.parentId, title, { x: draft.x, y: draft.y })}
          onTitleCancel={onDraftCancel}
          onMove={() => {}}
          onMoveEnd={() => {}}
          scale={scale}
        />
      )}
    </TicketCard>
  );
}

export { clampPosition, INNER_PAD as PADDING };
