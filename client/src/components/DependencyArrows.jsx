import { useEffect, useRef, useState } from 'react';
import { BOARD_H, BOARD_W } from '../constants.js';

const RADIUS = 12;
const STUB = 18;

function boxFromEl(el, boardRect, scale) {
  const r = el.getBoundingClientRect();
  return {
    x: (r.left - boardRect.left) / scale,
    y: (r.top - boardRect.top) / scale,
    w: r.width / scale,
    h: r.height / scale,
  };
}

function pickAnchors(from, to) {
  const fromCx = from.x + from.w / 2;
  const fromCy = from.y + from.h / 2;
  const toCx = to.x + to.w / 2;
  const toCy = to.y + to.h / 2;
  const dx = toCx - fromCx;
  const dy = toCy - fromCy;

  if (Math.abs(dx) >= Math.abs(dy) * 0.4) {
    if (dx >= 0) {
      return { x1: from.x + from.w, y1: fromCy, x2: to.x, y2: toCy, axis: 'h', dir: 1 };
    }
    return { x1: from.x, y1: fromCy, x2: to.x + to.w, y2: toCy, axis: 'h', dir: -1 };
  }
  if (dy >= 0) {
    return { x1: fromCx, y1: from.y + from.h, x2: toCx, y2: to.y, axis: 'v', dir: 1 };
  }
  return { x1: fromCx, y1: from.y, x2: toCx, y2: to.y + to.h, axis: 'v', dir: -1 };
}

function routePoints(anchor) {
  const { x1, y1, x2, y2, axis, dir } = anchor;
  if (axis === 'h') {
    const midX = (x1 + x2) / 2;
    return [
      [x1, y1],
      [x1 + dir * STUB, y1],
      [midX, y1],
      [midX, y2],
      [x2 - dir * STUB, y2],
      [x2, y2],
    ];
  }
  const midY = (y1 + y2) / 2;
  return [
    [x1, y1],
    [x1, y1 + dir * STUB],
    [x1, midY],
    [x2, midY],
    [x2, y2 - dir * STUB],
    [x2, y2],
  ];
}

function collapse(points) {
  const out = [];
  for (const pt of points) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev[0] - pt[0]) < 0.5 && Math.abs(prev[1] - pt[1]) < 0.5) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2];
      const b = out[out.length - 1];
      const col =
        (Math.abs(a[0] - b[0]) < 0.5 && Math.abs(b[0] - pt[0]) < 0.5) ||
        (Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[1] - pt[1]) < 0.5);
      if (col) out.pop();
    }
    out.push(pt);
  }
  return out;
}

function roundedPath(rawPoints) {
  const pts = collapse(rawPoints);
  if (pts.length < 2) return { d: '', pts };
  if (pts.length === 2) {
    const d = `M ${pts[0][0]} ${pts[0][1]} L ${pts[1][0]} ${pts[1][1]}`;
    return { d, pts };
  }

  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const d1 = Math.hypot(x1 - x0, y1 - y0);
    const d2 = Math.hypot(x2 - x1, y2 - y1);
    const r = Math.min(RADIUS, d1 / 2, d2 / 2);
    if (r < 1.5) {
      d += ` L ${x1} ${y1}`;
      continue;
    }
    const sx = x1 - ((x1 - x0) / d1) * r;
    const sy = y1 - ((y1 - y0) / d1) * r;
    const ex = x1 + ((x2 - x1) / d2) * r;
    const ey = y1 + ((y2 - y1) / d2) * r;
    d += ` L ${sx} ${sy} Q ${x1} ${y1} ${ex} ${ey}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return { d, pts };
}

function pointAlong(pts, t) {
  if (!pts.length) return { x: 0, y: 0 };
  if (pts.length === 1) return { x: pts[0][0], y: pts[0][1] };
  let total = 0;
  const segs = [];
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    segs.push(len);
    total += len;
  }
  if (total < 1) return { x: pts[0][0], y: pts[0][1] };
  let dist = Math.max(0, Math.min(1, t)) * total;
  for (let i = 1; i < pts.length; i++) {
    const len = segs[i - 1];
    if (dist <= len) {
      const k = len < 0.001 ? 0 : dist / len;
      return {
        x: pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k,
        y: pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k,
      };
    }
    dist -= len;
  }
  return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] };
}

function onSegment(a, b, along) {
  return {
    x: a[0] + (b[0] - a[0]) * along,
    y: a[1] + (b[1] - a[1]) * along,
  };
}

function labelPoint(pts, along = 0.5, fromStart = true) {
  if (pts.length >= 2) {
    const a = fromStart ? pts[0] : pts[pts.length - 2];
    const b = fromStart ? pts[1] : pts[pts.length - 1];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 20) {
      const t = 0.35 + along * 0.35;
      return onSegment(a, b, t);
    }
  }
  return pointAlong(pts, fromStart ? 0.2 + along * 0.15 : 0.65 + along * 0.15);
}

function assignGroup(group, fromStart) {
  group.sort((a, b) => a.fromY - b.fromY || a.fromX - b.fromX);
  group.forEach((line, i) => {
    const along = group.length === 1 ? 0.5 : i / Math.max(group.length - 1, 1);
    const p = labelPoint(line.pts, along, fromStart);
    line.mx = p.x;
    line.my = p.y - 10;
  });
}

function placeLabels(lines) {
  const labeled = lines.filter((l) => l.message);
  const byTo = new Map();
  const byFrom = new Map();
  for (const line of labeled) {
    if (!byTo.has(line.to)) byTo.set(line.to, []);
    byTo.get(line.to).push(line);
    if (!byFrom.has(line.from)) byFrom.set(line.from, []);
    byFrom.get(line.from).push(line);
  }

  for (const line of labeled) {
    const p = labelPoint(line.pts, 0.5, true);
    line.mx = p.x;
    line.my = p.y - 10;
  }

  const crowdedTo = new Set();
  for (const group of byTo.values()) {
    if (group.length > 1) {
      assignGroup(group, true);
      for (const line of group) crowdedTo.add(line.key);
    }
  }
  for (const group of byFrom.values()) {
    if (group.length > 1) {
      const onlyFanOut = group.filter((line) => !crowdedTo.has(line.key));
      if (onlyFanOut.length > 1) assignGroup(onlyFanOut, false);
    }
  }
}

export function findLca(root, a, b) {
  if (!root) return null;
  if (root.id === a || root.id === b) return root;
  const hits = [];
  for (const child of root.children || []) {
    const found = findLca(child, a, b);
    if (found) hits.push(found);
  }
  if (hits.length >= 2) return root;
  return hits[0] || null;
}

export default function DependencyArrows({
  dependencies,
  boardRef,
  scale,
  pan,
  tree,
  hostId = 'board',
  nested = false,
}) {
  const svgRef = useRef(null);
  const [lines, setLines] = useState([]);
  const markerId = `arrowhead-${hostId}`;

  useEffect(() => {
    const update = () => {
      if (!boardRef.current || !svgRef.current) return;
      const originRect = svgRef.current.getBoundingClientRect();
      const next = [];

      for (const dep of dependencies) {
        const fromEl = boardRef.current.querySelector(`[data-ticket-id="${dep.from}"]`);
        const toEl = boardRef.current.querySelector(`[data-ticket-id="${dep.to}"]`);
        if (!fromEl || !toEl) continue;

        const from = boxFromEl(fromEl, originRect, scale);
        const to = boxFromEl(toEl, originRect, scale);
        const routed = roundedPath(routePoints(pickAnchors(from, to)));
        if (!routed.d) continue;

        next.push({
          key: `${dep.from}-${dep.to}`,
          from: dep.from,
          to: dep.to,
          fromX: from.x,
          fromY: from.y + from.h / 2,
          d: routed.d,
          pts: routed.pts,
          mx: 0,
          my: 0,
          message: dep.message || '',
        });
      }

      placeLabels(next);
      setLines(next);
    };

    update();
    const ro = new ResizeObserver(update);
    if (boardRef.current) ro.observe(boardRef.current);
    if (svgRef.current) ro.observe(svgRef.current);
    window.addEventListener('resize', update);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [dependencies, boardRef, scale, pan, tree]);

  return (
    <svg
      ref={svgRef}
      className={`arrows-layer${nested ? ' arrows-layer-nested' : ''}`}
      width={nested ? '100%' : BOARD_W}
      height={nested ? '100%' : BOARD_H}
    >
      <defs>
        <marker
          id={markerId}
          markerWidth="9"
          markerHeight="7"
          refX="8"
          refY="3.5"
          orient="auto"
        >
          <polygon points="0 0, 9 3.5, 0 7" fill="#111" fillOpacity={nested ? 0.82 : 1} />
        </marker>
      </defs>
      {lines.map((line) => (
        <g key={line.key}>
          <g opacity={nested ? 0.82 : 1}>
            <path
              d={line.d}
              fill="none"
              stroke="#fff"
              strokeWidth="5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={line.d}
              fill="none"
              stroke="#111"
              strokeWidth="1.75"
              strokeLinejoin="round"
              strokeLinecap="round"
              markerEnd={`url(#${markerId})`}
            />
          </g>
          {line.message && (
            <text
              x={line.mx}
              y={line.my - 8}
              textAnchor="middle"
              className="arrow-label"
            >
              {line.message.length > 40 ? line.message.slice(0, 37) + '...' : line.message}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
