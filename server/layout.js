import {
  DEFAULT_GEOMETRY,
  INNER_PAD,
  BOARD_MARGIN,
  CARD_GAP,
  COL_GAP,
  BLOCK_GAP,
  HEADER_H,
  SUMMARY_BAND_H,
} from './utils.js';

/** Width / height the packed children should roughly have. */
const TARGET_ASPECT = 1.5;
/** Linked groups wider than this, and longer than this shape, are packed instead of put in columns. */
const STRIP_MIN_WIDTH = 2400;
const STRIP_ASPECT = 2.2;

function labelWidth(message) {
  if (!message || !String(message).trim()) return 0;
  const raw = String(message).trim();
  const text = raw.length > 40 ? `${raw.slice(0, 37)}...` : raw;
  return Math.ceil(text.length * 7.6) + 40;
}

export function collectIds(node, set = new Set()) {
  if (!node.isRoot) set.add(node.id);
  for (const child of node.children || []) collectIds(child, set);
  return set;
}

export function subtreeSize(node) {
  const kids = node.children || [];
  if (!kids.length) {
    return {
      w: node.geometry?.w || DEFAULT_GEOMETRY.w,
      h: node.geometry?.h || DEFAULT_GEOMETRY.h,
    };
  }
  let maxRight = INNER_PAD;
  let maxBottom = INNER_PAD;
  for (const child of kids) {
    const size = subtreeSize(child);
    const x = child.geometry?.x ?? INNER_PAD;
    const y = child.geometry?.y ?? INNER_PAD;
    maxRight = Math.max(maxRight, x + size.w);
    maxBottom = Math.max(maxBottom, y + size.h);
  }
  return {
    w: Math.max(DEFAULT_GEOMETRY.w, maxRight + INNER_PAD),
    h: Math.max(DEFAULT_GEOMETRY.h, HEADER_H + SUMMARY_BAND_H + maxBottom + INNER_PAD),
  };
}

export function placeBelowSiblings(siblings, origin = INNER_PAD) {
  if (!siblings.length) {
    return { ...DEFAULT_GEOMETRY, x: origin, y: origin };
  }
  let bottom = origin;
  for (const sibling of siblings) {
    const y = sibling.geometry?.y ?? origin;
    bottom = Math.max(bottom, y + subtreeSize(sibling).h);
  }
  return {
    x: origin,
    y: bottom + CARD_GAP,
    w: DEFAULT_GEOMETRY.w,
    h: DEFAULT_GEOMETRY.h,
  };
}

function connectedComponents(siblings, deps) {
  const n = siblings.length;
  const idSets = siblings.map((s) => collectIds(s));
  const adj = Array.from({ length: n }, () => []);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const linked = deps.some(
        (d) =>
          (idSets[i].has(d.from) && idSets[j].has(d.to)) ||
          (idSets[j].has(d.from) && idSets[i].has(d.to))
      );
      if (linked) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }

  const seen = new Array(n).fill(false);
  const groups = [];
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    const stack = [i];
    const group = [];
    seen[i] = true;
    while (stack.length) {
      const cur = stack.pop();
      group.push(cur);
      for (const next of adj[cur]) {
        if (!seen[next]) {
          seen[next] = true;
          stack.push(next);
        }
      }
    }
    group.sort((a, b) => siblings[a].title.localeCompare(siblings[b].title));
    groups.push(group);
  }

  groups.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    return siblings[a[0]].title.localeCompare(siblings[b[0]].title);
  });
  return groups;
}

/**
 * Column number for every card in a linked group: a card sits right of what it needs.
 * Links between nested tickets can make two siblings depend on each other. Those
 * circles are cut at their weakest link, otherwise they push cards ever further right.
 */
function ranksForGroup(indices, siblings, deps) {
  const idToIndex = new Map();
  indices.forEach((i) => {
    for (const id of collectIds(siblings[i])) idToIndex.set(id, i);
  });

  const weights = new Map();
  for (const dep of deps) {
    const from = idToIndex.get(dep.from);
    const to = idToIndex.get(dep.to);
    if (from === undefined || to === undefined || from === to) continue;
    const key = `${from}:${to}`;
    const edge = weights.get(key) || { from, to, weight: 0 };
    edge.weight += 1;
    weights.set(key, edge);
  }

  const needs = new Map(indices.map((i) => [i, []]));
  const reaches = (start, goal) => {
    const stack = [start];
    const seen = new Set(stack);
    while (stack.length) {
      const cur = stack.pop();
      if (cur === goal) return true;
      for (const next of needs.get(cur)) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    return false;
  };
  const edges = [...weights.values()].sort((a, b) => b.weight - a.weight);
  for (const { from, to } of edges) {
    if (!reaches(to, from)) needs.get(from).push(to);
  }

  const rank = {};
  const visit = (i) => {
    if (rank[i] === undefined) {
      rank[i] = needs.get(i).reduce((max, n) => Math.max(max, visit(n) + 1), 0);
    }
    return rank[i];
  };
  indices.forEach(visit);
  return rank;
}

function depConnects(dep, idsA, idsB) {
  return (
    (idsA.has(dep.from) && idsB.has(dep.to)) ||
    (idsB.has(dep.from) && idsA.has(dep.to))
  );
}

function gapAfterColumn(rankA, rankB, columns, siblings, deps) {
  let gap = COL_GAP;
  const leftIds = new Set();
  const rightIds = new Set();
  for (const i of columns.get(rankA) || []) collectIds(siblings[i], leftIds);
  for (const i of columns.get(rankB) || []) collectIds(siblings[i], rightIds);
  for (const dep of deps) {
    if (!depConnects(dep, leftIds, rightIds)) continue;
    gap = Math.max(gap, labelWidth(dep.message));
  }
  return gap;
}

function gapBetweenRows(indexA, indexB, siblings, deps) {
  const idsA = collectIds(siblings[indexA]);
  const idsB = collectIds(siblings[indexB]);
  let gap = CARD_GAP;
  for (const dep of deps) {
    if (!depConnects(dep, idsA, idsB)) continue;
    if (dep.message && String(dep.message).trim()) gap = Math.max(gap, 52);
  }
  return gap;
}

/**
 * Reorder each column so cards sit near the cards they depend on,
 * which keeps the dependency arrows short and mostly uncrossed.
 */
function orderColumns(ranks, columns, siblings, deps) {
  const links = new Map();
  const indices = ranks.flatMap((r) => columns.get(r));
  const idToIndex = new Map();
  for (const i of indices) {
    links.set(i, []);
    for (const id of collectIds(siblings[i])) idToIndex.set(id, i);
  }
  for (const dep of deps) {
    const a = idToIndex.get(dep.from);
    const b = idToIndex.get(dep.to);
    if (a === undefined || b === undefined || a === b) continue;
    links.get(a).push(b);
    links.get(b).push(a);
  }

  const place = new Map();
  const savePlaces = (items) => {
    items.forEach((i, idx) => place.set(i, (idx + 0.5) / items.length));
  };
  ranks.forEach((r) => savePlaces(columns.get(r)));

  for (let pass = 0; pass < 4; pass++) {
    const order = pass % 2 ? [...ranks].reverse() : ranks;
    for (const r of order) {
      const items = columns.get(r);
      const own = new Set(items);
      const target = new Map();
      for (const i of items) {
        const near = links.get(i).filter((n) => !own.has(n));
        target.set(
          i,
          near.length ? near.reduce((sum, n) => sum + place.get(n), 0) / near.length : place.get(i)
        );
      }
      items.sort((x, y) => target.get(x) - target.get(y) || place.get(x) - place.get(y));
      savePlaces(items);
    }
  }
}

/** Smaller is better: total area, with a penalty for long strips. */
function layoutScore(width, height) {
  return width * height * (1 + 0.35 * Math.abs(Math.log(width / height / TARGET_ASPECT)));
}

/** Lay out one linked group from (0, 0). Returns the block to be packed. */
function buildGroupBlock(indices, siblings, deps) {
  const rank = ranksForGroup(indices, siblings, deps);
  const sizes = new Map(indices.map((i) => [i, subtreeSize(siblings[i])]));
  const columns = new Map();
  for (const i of indices) {
    const r = rank[i] || 0;
    if (!columns.has(r)) columns.set(r, []);
    columns.get(r).push(i);
  }
  const ranks = [...columns.keys()].sort((a, b) => a - b);
  for (const r of ranks) {
    columns.get(r).sort((a, b) => siblings[a].title.localeCompare(siblings[b].title));
  }
  orderColumns(ranks, columns, siblings, deps);

  // A long column wraps into side-by-side lanes instead of one tall strip.
  let area = 0;
  let tallest = 0;
  for (const size of sizes.values()) {
    area += (size.w + CARD_GAP) * (size.h + CARD_GAP);
    tallest = Math.max(tallest, size.h);
  }

  let best = null;
  for (let step = 0; step <= 8; step++) {
    const maxHeight = Math.max(tallest, Math.sqrt(area / TARGET_ASPECT) * (0.8 + step * 0.15));
    const block = placeColumns(ranks, columns, sizes, maxHeight, siblings, deps);
    const score = layoutScore(block.w, block.h);
    if (!best || score < best.score) best = { ...block, score };
  }

  // A long chain of big cards makes a strip wider than the board. Pack those instead,
  // still in dependency order, so what others need comes first.
  if (best.w > STRIP_MIN_WIDTH && best.w / best.h > STRIP_ASPECT) {
    const order = ranks.flatMap((r) => columns.get(r));
    const packed = packBest(order.map((i) => ({ ...sizes.get(i), gap: COL_GAP })));
    best = {
      cards: order.map((index, n) => ({ index, ...packed.spots[n] })),
      w: packed.width,
      h: packed.height,
    };
  }
  return { cards: best.cards, w: best.w, h: best.h, gap: BLOCK_GAP, title: siblings[indices[0]].title };
}

function placeColumns(ranks, columns, sizes, maxHeight, siblings, deps) {
  const cards = [];
  let x = 0;
  let height = 0;
  let right = 0;
  ranks.forEach((r, k) => {
    let y = 0;
    let laneWidth = 0;
    let previous = null;
    for (const i of columns.get(r)) {
      const size = sizes.get(i);
      const gap = previous === null ? 0 : gapBetweenRows(previous, i, siblings, deps);
      if (previous !== null && y + gap + size.h > maxHeight) {
        x += laneWidth + CARD_GAP;
        y = 0;
        laneWidth = 0;
      } else {
        y += gap;
      }
      cards.push({ index: i, x, y });
      y += size.h;
      laneWidth = Math.max(laneWidth, size.w);
      height = Math.max(height, y);
      previous = i;
    }
    right = x + laneWidth;
    if (k < ranks.length - 1) x = right + gapAfterColumn(r, ranks[k + 1], columns, siblings, deps);
  });
  return { cards, w: right, h: height };
}

/** Place blocks one by one at the highest free spot (skyline packing). */
function packBlocks(blocks, maxWidth) {
  let skyline = [{ x: 0, w: maxWidth, y: 0 }];
  const spots = [];
  let width = 0;
  let height = 0;

  for (const block of blocks) {
    const needW = Math.min(block.w + block.gap, maxWidth);
    let best = null;
    for (let s = 0; s < skyline.length; s++) {
      const x = skyline[s].x;
      if (x + needW > maxWidth + 0.01) break;
      let y = 0;
      for (let t = s; t < skyline.length && skyline[t].x < x + needW; t++) {
        y = Math.max(y, skyline[t].y);
      }
      if (!best || y < best.y) best = { x, y };
    }
    spots.push(best);
    width = Math.max(width, best.x + block.w);
    height = Math.max(height, best.y + block.h);

    const end = best.x + needW;
    const next = [];
    for (const seg of skyline) {
      const segEnd = seg.x + seg.w;
      if (seg.x < best.x) next.push({ x: seg.x, w: Math.min(segEnd, best.x) - seg.x, y: seg.y });
      if (segEnd > end) {
        const from = Math.max(seg.x, end);
        next.push({ x: from, w: segEnd - from, y: seg.y });
      }
    }
    next.push({ x: best.x, w: needW, y: best.y + block.h + block.gap });
    skyline = next.filter((seg) => seg.w > 0.01).sort((a, b) => a.x - b.x);
  }
  return { spots, width, height };
}

/** Try several widths and keep the tightest result close to the target shape. */
function packBest(blocks) {
  const widest = Math.max(...blocks.map((b) => b.w + b.gap));
  const area = blocks.reduce((sum, b) => sum + (b.w + b.gap) * (b.h + b.gap), 0);
  const ideal = Math.sqrt(area * TARGET_ASPECT);
  let best = null;
  for (let step = 0; step <= 16; step++) {
    const packed = packBlocks(blocks, Math.max(widest, ideal * (0.7 + step * 0.06)));
    const score = layoutScore(packed.width, packed.height);
    if (!best || score < best.score) best = { ...packed, score };
  }
  return best;
}

export function assignSiblingPositions(siblings, deps, origin = INNER_PAD) {
  if (!siblings.length) return;
  const blocks = connectedComponents(siblings, deps).map((group) => {
    if (group.length > 1) return buildGroupBlock(group, siblings, deps);
    const size = subtreeSize(siblings[group[0]]);
    return {
      cards: [{ index: group[0], x: 0, y: 0 }],
      w: size.w,
      h: size.h,
      gap: CARD_GAP,
      title: siblings[group[0]].title,
    };
  });

  // Linked groups first, then large cards, then small ones by name.
  blocks.sort(
    (a, b) =>
      (b.cards.length > 1) - (a.cards.length > 1) ||
      b.h - a.h ||
      a.title.localeCompare(b.title)
  );

  const { spots } = packBest(blocks);
  blocks.forEach((block, n) => {
    for (const card of block.cards) {
      const geom = siblings[card.index].geometry || { ...DEFAULT_GEOMETRY };
      siblings[card.index].geometry = {
        ...geom,
        x: Math.round(origin + spots[n].x + card.x),
        y: Math.round(origin + spots[n].y + card.y),
        w: geom.w || DEFAULT_GEOMETRY.w,
        h: geom.h || DEFAULT_GEOMETRY.h,
      };
    }
  });
}

export function layoutTree(node, deps) {
  for (const child of node.children || []) layoutTree(child, deps);
  const origin = node.isRoot ? BOARD_MARGIN : INNER_PAD;
  assignSiblingPositions(node.children || [], deps, origin);
  if (!node.isRoot) {
    const size = subtreeSize(node);
    node.geometry = {
      ...(node.geometry || { ...DEFAULT_GEOMETRY }),
      w: size.w,
      h: size.h,
    };
  }
}
