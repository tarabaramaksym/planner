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

function ranksForGroup(indices, siblings, deps) {
  const member = new Set(indices);
  const idToIndex = new Map();
  indices.forEach((i) => {
    for (const id of collectIds(siblings[i])) idToIndex.set(id, i);
  });

  const rank = {};
  indices.forEach((i) => {
    rank[i] = 0;
  });

  for (let pass = 0; pass < indices.length + 2; pass++) {
    let changed = false;
    for (const dep of deps) {
      const fromI = idToIndex.get(dep.from);
      const toI = idToIndex.get(dep.to);
      if (fromI === undefined || toI === undefined || fromI === toI) continue;
      if (!member.has(fromI) || !member.has(toI)) continue;
      const next = rank[toI] + 1;
      if (next > rank[fromI]) {
        rank[fromI] = next;
        changed = true;
      }
    }
    if (!changed) break;
  }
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

function layoutGroup(indices, siblings, deps, originX, originY) {
  const rank = ranksForGroup(indices, siblings, deps);
  const columns = new Map();
  for (const i of indices) {
    const r = rank[i] || 0;
    if (!columns.has(r)) columns.set(r, []);
    columns.get(r).push(i);
  }

  const ranks = [...columns.keys()].sort((a, b) => a - b);
  const colWidths = {};
  for (const r of ranks) {
    columns.get(r).sort((a, b) => siblings[a].title.localeCompare(siblings[b].title));
    colWidths[r] = 0;
    for (const i of columns.get(r)) {
      colWidths[r] = Math.max(colWidths[r], subtreeSize(siblings[i]).w);
    }
  }

  const colX = {};
  let x = originX;
  for (let k = 0; k < ranks.length; k++) {
    const r = ranks[k];
    colX[r] = x;
    x += colWidths[r];
    if (k < ranks.length - 1) {
      x += gapAfterColumn(r, ranks[k + 1], columns, siblings, deps);
    }
  }

  let bottom = originY;
  for (const r of ranks) {
    const items = columns.get(r);
    let y = originY;
    items.forEach((i, idx) => {
      const size = subtreeSize(siblings[i]);
      const geom = siblings[i].geometry || { ...DEFAULT_GEOMETRY };
      siblings[i].geometry = {
        ...geom,
        x: colX[r],
        y,
        w: geom.w || DEFAULT_GEOMETRY.w,
        h: geom.h || DEFAULT_GEOMETRY.h,
      };
      y += size.h;
      if (idx < items.length - 1) {
        y += gapBetweenRows(i, items[idx + 1], siblings, deps);
      }
    });
    bottom = Math.max(bottom, y);
  }
  return bottom;
}

export function assignSiblingPositions(siblings, deps, origin = INNER_PAD) {
  if (!siblings.length) return;
  const groups = connectedComponents(siblings, deps);
  let blockY = origin;
  for (const group of groups) {
    const bottom = layoutGroup(group, siblings, deps, origin, blockY);
    blockY = bottom + BLOCK_GAP;
  }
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
