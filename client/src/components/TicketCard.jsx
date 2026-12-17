import { memo, useEffect, useRef, useState } from 'react';
import { renderMarkdown } from '../markdown.js';
import { useCanvasScale } from '../canvas-scale.js';

function CardSummary({ text, band }) {
  const wrapRef = useRef(null);
  const [faded, setFaded] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !text) return;
    const check = () => setFaded(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  return (
    <div ref={wrapRef} className={`card-summary${band ? ' band' : ''}${faded ? ' faded' : ''}`}>
      {text ? (
        <div
          className="card-summary-inner"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(text, '') }}
        />
      ) : null}
    </div>
  );
}

function TicketCard({
  id,
  title,
  geometry,
  selected,
  dropTarget,
  draft,
  hidden,
  onSelect,
  onTitleChange,
  onTitleCommit,
  onTitleCancel,
  onMoveEnd,
  onDropTarget,
  onDrop,
  onConnectStart,
  onDragStart,
  onDragEnd,
  onAddChild,
  onContextMenu,
  children,
  summary,
  summaryBand,
  color = 'white',
  colorDimmed = false,
  dragEnabled = true,
  showHandles,
  showDetail = true,
}) {
  const cardRef = useRef(null);
  const scaleRef = useCanvasScale();
  const geomRef = useRef(geometry);
  const [draftTitle, setDraftTitle] = useState('');
  const [lift, setLift] = useState(null);
  const committedRef = useRef(false);
  const draftTitleRef = useRef('');

  geomRef.current = geometry;
  draftTitleRef.current = draftTitle;

  useEffect(() => {
    if (!draft) return;
    const onPointerDown = (e) => {
      if (committedRef.current) return;
      if (cardRef.current && cardRef.current.contains(e.target)) return;
      const next = draftTitleRef.current.trim();
      committedRef.current = true;
      if (next) onTitleCommit?.(next);
      else onTitleCancel?.();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [draft, onTitleCommit, onTitleCancel]);

  const handleCardPointerDown = (e) => {
    if (e.button !== 0) return;
    if (draft || e.target.closest('.no-drag')) return;
    if (!dragEnabled) return;
    e.stopPropagation();
    onSelect?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = geomRef.current.x;
    const origY = geomRef.current.y;
    let moved = false;
    onDragStart?.(id);

    const onMovePtr = (ev) => {
      const s = scaleRef.current;
      const dx = (ev.clientX - startX) / s;
      const dy = (ev.clientY - startY) / s;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      moved = true;
      setLift({ x: dx, y: dy });
    };

    const onUp = (ev) => {
      window.removeEventListener('pointermove', onMovePtr);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const s = scaleRef.current;
      const dx = (ev.clientX - startX) / s;
      const dy = (ev.clientY - startY) / s;
      const next = {
        x: origX + dx,
        y: origY + dy,
        w: geomRef.current.w,
        h: geomRef.current.h,
      };
      if (moved) onMoveEnd?.(next);
      setLift(null);
      onDragEnd?.();
    };

    window.addEventListener('pointermove', onMovePtr);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleTitleBlur = (e) => {
    if (draft) return;
    const next = e.target.value.trim();
    if (next && next !== title) onTitleChange(next);
    else e.target.value = title;
  };

  const handleTitleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (draft) {
        const next = draftTitleRef.current.trim();
        if (!next) {
          committedRef.current = true;
          onTitleCancel?.();
        } else {
          committedRef.current = true;
          onTitleCommit?.(next);
        }
      } else {
        e.target.blur();
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (draft) {
        committedRef.current = true;
        onTitleCancel?.();
      } else {
        e.target.value = title;
        e.target.blur();
      }
    }
  };

  return (
    <div
      ref={cardRef}
      className={`ticket-card ${selected ? 'selected' : ''} ${dropTarget ? 'drop-target' : ''} ${draft ? 'draft' : ''} ${hidden ? 'dimmed' : ''} ${colorDimmed ? 'color-dimmed' : ''} ${showDetail ? '' : 'simple'}${lift ? ' lifting' : ''}`}
      style={{
        left: geometry.x,
        top: geometry.y,
        width: geometry.w,
        height: geometry.h,
        transform: lift ? `translate(${lift.x}px, ${lift.y}px)` : undefined,
      }}
      data-ticket-id={id}
      onPointerDown={handleCardPointerDown}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect?.();
        onContextMenu?.(e, id);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        onDropTarget?.(true);
      }}
      onDragLeave={() => onDropTarget?.(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDrop?.();
      }}
    >
      <div className={`ticket-header color-${color || 'white'}`}>
        {draft ? (
          <input
            className="ticket-title no-drag"
            value={draftTitle}
            placeholder="Ticket title"
            autoFocus
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={handleTitleKeyDown}
          />
        ) : showDetail ? (
          <input
            className="ticket-title no-drag"
            key={title}
            defaultValue={title}
            onPointerDown={(e) => e.stopPropagation()}
            onBlur={handleTitleBlur}
            onKeyDown={handleTitleKeyDown}
          />
        ) : (
          <span className="ticket-title-static">{title}</span>
        )}
        {showDetail && !draft && (
          <button
            type="button"
            className="card-plus no-drag"
            title="Add child"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onAddChild?.(id);
            }}
          >
            +
          </button>
        )}
      </div>
      <div className="ticket-body">
        {showDetail && (summary || summaryBand) && <CardSummary text={summary} band={summaryBand} />}
        {summaryBand ? <div className="ticket-nest">{children}</div> : children}
      </div>
      {showDetail && (showHandles ?? selected) && !draft && (
        <>
          <div
            className="reparent-handle no-drag"
            draggable
            title="Drag onto another card to nest"
            onPointerDown={(e) => e.stopPropagation()}
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.setData('text/ticket-id', id);
              e.dataTransfer.effectAllowed = 'move';
              onDragStart?.(id);
            }}
            onDragEnd={() => onDragEnd?.()}
          />
          <div
            className="connect-handle no-drag"
            title="Click then click another card to link"
            onPointerDown={(e) => {
              e.stopPropagation();
              onConnectStart?.();
            }}
          />
        </>
      )}
    </div>
  );
}

export default memo(TicketCard);
