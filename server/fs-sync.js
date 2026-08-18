import fs from 'fs';
import path from 'path';
import {
	DEFAULT_GEOMETRY,
	INNER_PAD,
	BOARD_MARGIN,
	generateId,
	titleToSlug,
	uniqueSlug,
	normalizeColor,
	readJson,
	writeJson,
	writeJsonIfChanged,
	readText,
	writeText,
	listDirs,
	copyDir,
	removeDir,
	renameDir,
} from './utils.js';
import {
	getDefaultProjectParent,
	getRoots,
	getRoot,
	insertRoot,
	updateRootTitle,
	upsertCoordinate,
	getCoordinatesForRoot,
	deleteCoordinate,
	clearCoordinatesForRoot,
	deleteRoot,
} from './db.js';
import {
	resolveRootFolderPath,
	isProjectPathRegistered,
	plannerWorkspacePath,
	targetProjectPath,
	PLANNER_DATA_DIR,
} from './paths.js';
import { initNewProjectFiles, writeProjectReadme } from './defaults.js';
import { layoutTree, placeBelowSiblings } from './layout.js';
import { ensurePlannerDataDir } from './data-sync.js';

const CONTENT_FILES = {
	summary: 'summary.md',
	aiDetails: 'ai-details.md',
	aiLogs: 'ai-logs.md',
};

export function getTicketFolderPath(rootFolderPath, relativePath) {
	if (!relativePath) return rootFolderPath;
	return path.join(rootFolderPath, relativePath);
}

export function readMeta(folderPath, isRoot = false) {
	const meta = readJson(path.join(folderPath, 'meta.json'), {});
	if (!meta.id) return null;
	if (isRoot) {
		return { id: meta.id };
	}
	const hasPos = typeof meta.x === 'number' && typeof meta.y === 'number';
	return {
		id: meta.id,
		x: hasPos ? meta.x : null,
		y: hasPos ? meta.y : null,
		w: typeof meta.w === 'number' ? meta.w : DEFAULT_GEOMETRY.w,
		h: typeof meta.h === 'number' ? meta.h : DEFAULT_GEOMETRY.h,
		color: normalizeColor(meta.color),
		hasPos,
	};
}

export function writeMeta(folderPath, meta, isRoot = false) {
	const filePath = path.join(folderPath, 'meta.json');
	if (isRoot) {
		return writeJsonIfChanged(filePath, { id: meta.id });
	}
	const color = normalizeColor(meta.color);
	const payload = {
		id: meta.id,
		x: meta.x,
		y: meta.y,
		w: meta.w,
		h: meta.h,
	};
	if (color !== 'white') payload.color = color;
	return writeJsonIfChanged(filePath, payload);
}

export function readMap(rootFolderPath) {
	return readJson(path.join(rootFolderPath, 'map.json'), { tickets: {}, dependencies: [] });
}

export function writeMap(rootFolderPath, mapData) {
	const payload = {
		tickets: mapData.tickets || {},
		dependencies: mapData.dependencies || [],
	};
	return writeJsonIfChanged(path.join(rootFolderPath, 'map.json'), payload);
}

function findIdByPath(map, relPath) {
	for (const [id, entry] of Object.entries(map.tickets || {})) {
		if (entry.path === relPath) return id;
	}
	return null;
}

function applyTitlesFromMap(node, map) {
	const entry = map.tickets?.[node.id];
	if (entry?.title) node.title = entry.title;
	for (const child of node.children) applyTitlesFromMap(child, map);
}

function scanTicketDir(
	dirPath,
	relativePath,
	rootId,
	rootFolderPath,
	isRoot = false,
	repair = false,
	onWrite = null,
	siblingNodes = [],
	origin = INNER_PAD
) {
	const map = readMap(rootFolderPath);
	let meta = readMeta(dirPath, isRoot);
	let id = meta?.id || findIdByPath(map, relativePath || '');

	if (!id) {
		id = generateId();
	}

	const slug = relativePath ? relativePath.split(/[/\\]/).pop() : path.basename(dirPath);
	const mapped = map.tickets?.[id];
	const title =
		mapped?.title || slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

	if (!meta) {
		meta = isRoot ? { id } : { id, ...placeBelowSiblings(siblingNodes, origin) };
		if (repair) {
			const wrote = writeMeta(dirPath, meta, isRoot);
			if (wrote) onWrite?.();
		}
	} else if (!isRoot && !meta.hasPos) {
		const placed = placeBelowSiblings(siblingNodes, origin);
		meta.x = placed.x;
		meta.y = placed.y;
		meta.w = meta.w || placed.w;
		meta.h = meta.h || placed.h;
		if (repair) {
			const wrote = writeMeta(dirPath, meta, false);
			if (wrote) onWrite?.();
		}
	}

	if (!isRoot) {
		upsertCoordinate({
			ticketId: id,
			rootId,
			x: meta.x,
			y: meta.y,
			w: meta.w,
			h: meta.h,
		});
	}

	const node = {
		id,
		title,
		slug,
		path: relativePath || '',
		isRoot,
		geometry: isRoot ? null : { x: meta.x, y: meta.y, w: meta.w, h: meta.h },
		color: isRoot ? 'white' : meta.color || 'white',
		summary: isRoot ? '' : readText(path.join(dirPath, CONTENT_FILES.summary)) || '',
		children: [],
	};

	for (const childSlug of listDirs(dirPath)) {
		if (childSlug === PLANNER_DATA_DIR) continue;
		const childRel = relativePath ? `${relativePath}/${childSlug}` : childSlug;
		node.children.push(
			scanTicketDir(
				path.join(dirPath, childSlug),
				childRel,
				rootId,
				rootFolderPath,
				false,
				repair,
				onWrite,
				node.children,
				node.isRoot ? BOARD_MARGIN : INNER_PAD
			)
		);
	}

	return node;
}

export function rebuildMapFromTree(rootFolderPath, tree) {
	const map = readMap(rootFolderPath);
	const oldTickets = map.tickets || {};
	const tickets = {};
	const walk = (node) => {
		const existing = oldTickets[node.id];
		const title = existing?.title || node.title;
		node.title = title;
		tickets[node.id] = { title, path: node.path };
		for (const child of node.children) walk(child);
	};
	walk(tree);

	const validIds = new Set(Object.keys(tickets));
	const dependencies = (map.dependencies || []).filter(
		(d) => validIds.has(d.from) && validIds.has(d.to) && d.from !== d.to
	);

	const nextMap = { tickets, dependencies };
	const changed = writeMap(rootFolderPath, nextMap);
	return { map: nextMap, changed };
}

export function scanRoot(rootRecord, { repair = false } = {}) {
	const rootFolderPath = resolveRootFolderPath(rootRecord);
	if (!rootFolderPath) throw new Error('Root folder path not set');
	if (!fs.existsSync(rootFolderPath)) {
		fs.mkdirSync(rootFolderPath, { recursive: true });
	}

	let changed = false;
	const markChanged = () => {
		changed = true;
	};

	const tree = scanTicketDir(rootFolderPath, '', rootRecord.id, rootFolderPath, true, repair, markChanged);
	tree.title = rootRecord.title;

	let map;
	if (repair) {
		const rebuilt = rebuildMapFromTree(rootFolderPath, tree);
		map = rebuilt.map;
		if (rebuilt.changed) changed = true;
	} else {
		map = readMap(rootFolderPath);
		applyTitlesFromMap(tree, map);
	}

	return { tree, map, changed };
}

export function scanAllRoots() {
	return getRoots().map((root) => scanRoot(root, { repair: true }));
}

export function findNodeInTree(tree, id) {
	if (tree.id === id) return tree;
	for (const child of tree.children) {
		const found = findNodeInTree(child, id);
		if (found) return found;
	}
	return null;
}

export function findParentInTree(tree, id) {
	for (const child of tree.children) {
		if (child.id === id) return tree;
		const found = findParentInTree(child, id);
		if (found) return found;
	}
	return null;
}

function collectSlugs(tree, excludeId = null) {
	const slugs = new Set();
	const walk = (node) => {
		if (node.id !== excludeId) slugs.add(node.slug);
		for (const child of node.children) walk(child);
	};
	walk(tree);
	return slugs;
}

function getRootFolder(rootId) {
	const root = getRoot(rootId);
	if (!root) throw new Error('Root not found');
	return resolveRootFolderPath(root);
}

function getRootFolderForTicket(rootId) {
	return getRootFolder(rootId);
}

export function getRootIdForTicket(rootId, ticketId) {
	return rootId;
}

function prettyTitleFromPath(absPath) {
	const target = targetProjectPath(absPath);
	const name = path.basename(target || absPath);
	return name.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function resolveExistingWorkspace(pickedPath) {
	const abs = path.resolve(pickedPath);
	const nested = plannerWorkspacePath(abs);
	if (fs.existsSync(path.join(nested, 'map.json')) || fs.existsSync(path.join(nested, 'meta.json'))) {
		return nested;
	}
	if (fs.existsSync(path.join(abs, 'map.json')) || fs.existsSync(path.join(abs, 'meta.json'))) {
		return abs;
	}
	return nested;
}

export function createRoot(title, folderPath) {
	if (!folderPath) throw new Error('folderPath required');
	const workspace = plannerWorkspacePath(folderPath);
	if (isProjectPathRegistered(folderPath) || isProjectPathRegistered(workspace)) {
		throw new Error('A project is already registered at this path');
	}

	fs.mkdirSync(workspace, { recursive: true });
	const id = generateId();
	const resolvedTitle = (title && title.trim()) || prettyTitleFromPath(workspace);
	initNewProjectFiles(workspace, id, resolvedTitle);
	insertRoot({ id, title: resolvedTitle, folderPath: workspace });
	ensurePlannerDataDir(workspace);
	return scanRoot(getRoot(id), { repair: true });
}

export function createTicket(rootId, parentId, title, geometryInput = null) {
	const root = getRoot(rootId);
	if (!root) throw new Error('Root not found');
	const { tree } = scanRoot(root, { repair: false });
	const parent = parentId === rootId ? tree : findNodeInTree(tree, parentId);
	if (!parent) throw new Error('Parent not found');

	const rootFolder = getRootFolder(rootId);
	const parentFolder = parent.isRoot ? rootFolder : path.join(rootFolder, parent.path);
	const siblingSlugs = collectSlugs(tree);
	const slug = uniqueSlug(titleToSlug(title), siblingSlugs);
	const id = generateId();
	const ticketFolder = path.join(parentFolder, slug);
	fs.mkdirSync(ticketFolder, { recursive: true });

	const geometry =
		typeof geometryInput?.x === 'number' && typeof geometryInput?.y === 'number'
			? {
				x: geometryInput.x,
				y: geometryInput.y,
				w: DEFAULT_GEOMETRY.w,
				h: DEFAULT_GEOMETRY.h,
			}
			: placeBelowSiblings(parent.children || [], parent.isRoot ? BOARD_MARGIN : INNER_PAD);
	writeMeta(ticketFolder, { id, ...geometry }, false);
	upsertCoordinate({ ticketId: id, rootId, ...geometry });

	const relativePath = parent.isRoot ? slug : `${parent.path}/${slug}`;
	const map = readMap(rootFolder);
	map.tickets[id] = { title, path: relativePath };
	writeMap(rootFolder, map);

	return { ...scanRoot(root), createdId: id };
}

export function updateTicketTitle(rootId, ticketId, title) {
	const root = getRoot(rootId);
	const { tree } = scanRoot(root);
	const node = findNodeInTree(tree, ticketId);
	if (!node) throw new Error('Ticket not found');

	const rootFolder = getRootFolder(rootId);
	const oldFolder = node.isRoot ? rootFolder : path.join(rootFolder, node.path);

	if (node.isRoot) {
		updateRootTitle(ticketId, title);
		const map = readMap(rootFolder);
		if (map.tickets[ticketId]) map.tickets[ticketId].title = title;
		writeMap(rootFolder, map);
		return scanRoot(getRoot(rootId));
	}

	const parent = findParentInTree(tree, ticketId);
	const parentFolder = parent.isRoot ? rootFolder : path.join(rootFolder, parent.path);
	const siblingSlugs = collectSlugs(tree, ticketId);
	const newSlug = uniqueSlug(titleToSlug(title), siblingSlugs);
	const newFolder = path.join(parentFolder, newSlug);

	if (oldFolder !== newFolder) {
		renameDir(oldFolder, newFolder);
	}

	const newPath = parent.isRoot ? newSlug : `${parent.path}/${newSlug}`;
	const map = readMap(rootFolder);
	map.tickets[ticketId] = { title, path: newPath };
	writeMap(rootFolder, map);

	return scanRoot(root);
}

export function updateTicketGeometry(rootId, ticketId, geometry, flushToFile = true) {
	const root = getRoot(rootId);
	const { tree } = scanRoot(root);
	const node = findNodeInTree(tree, ticketId);
	if (!node || node.isRoot) throw new Error('Ticket not found');

	upsertCoordinate({
		ticketId,
		rootId,
		x: geometry.x,
		y: geometry.y,
		w: geometry.w,
		h: geometry.h,
	});

	if (flushToFile) {
		const rootFolder = getRootFolder(rootId);
		const folder = path.join(rootFolder, node.path);
		writeMeta(folder, { id: ticketId, ...geometry, color: node.color }, false);
	}

	return getCoordinateCached(rootId, ticketId);
}

export function updateTicketColor(rootId, ticketId, color) {
	const root = getRoot(rootId);
	const { tree } = scanRoot(root);
	const node = findNodeInTree(tree, ticketId);
	if (!node || node.isRoot) throw new Error('Ticket not found');

	const next = normalizeColor(color);
	const rootFolder = getRootFolder(rootId);
	const folder = path.join(rootFolder, node.path);
	writeMeta(folder, { id: ticketId, ...node.geometry, color: next }, false);
	return scanRoot(root);
}

function getCoordinateCached(rootId, ticketId) {
	const coords = getCoordinatesForRoot(rootId);
	return coords.find((c) => c.ticket_id === ticketId);
}

export function isDescendant(tree, ancestorId, nodeId) {
	const ancestor = findNodeInTree(tree, ancestorId);
	if (!ancestor) return false;
	const walk = (node) => {
		if (node.id === nodeId) return true;
		return node.children.some(walk);
	};
	return walk(ancestor);
}

export function reparentTicket(rootId, ticketId, newParentId) {
	const root = getRoot(rootId);
	const { tree } = scanRoot(root);
	const node = findNodeInTree(tree, ticketId);
	if (!node || node.isRoot) throw new Error('Cannot reparent root');

	if (ticketId === newParentId) throw new Error('Cannot reparent to self');
	if (isDescendant(tree, ticketId, newParentId)) throw new Error('Cannot reparent into descendant');

	const newParent = newParentId === rootId ? tree : findNodeInTree(tree, newParentId);
	if (!newParent) throw new Error('New parent not found');

	const rootFolder = getRootFolder(rootId);
	const oldFolder = path.join(rootFolder, node.path);
	const newParentFolder = newParent.isRoot ? rootFolder : path.join(rootFolder, newParent.path);
	const siblingSlugs = collectSlugs(tree, ticketId);
	const slug = uniqueSlug(node.slug, siblingSlugs);
	const newFolder = path.join(newParentFolder, slug);

	renameDir(oldFolder, newFolder);

	const newPath = newParent.isRoot ? slug : `${newParent.path}/${slug}`;
	const map = readMap(rootFolder);
	map.tickets[ticketId] = { title: node.title, path: newPath };

	const updatePaths = (n, oldPrefix, newPrefix) => {
		if (!n.isRoot && n.id !== ticketId) {
			if (n.path.startsWith(oldPrefix + '/') || n.path === oldPrefix) {
				const suffix = n.path.slice(oldPrefix.length);
				const updated = newPrefix + suffix;
				map.tickets[n.id].path = updated;
				n.path = updated;
			}
		}
		for (const child of n.children) updatePaths(child, oldPrefix, newPrefix);
	};
	updatePaths(tree, node.path, newPath);
	writeMap(rootFolder, map);

	return scanRoot(root);
}

export function unregisterRoot(rootId) {
	clearCoordinatesForRoot(rootId);
	deleteRoot(rootId);
}

export function deleteTicket(rootId, ticketId) {
	const root = getRoot(rootId);
	const { tree } = scanRoot(root);
	const node = findNodeInTree(tree, ticketId);
	if (!node) throw new Error('Ticket not found');

	if (node.isRoot) {
		throw new Error('Use unregister to remove a project without deleting its folder');
	}

	const rootFolder = getRootFolder(rootId);
	const folder = path.join(rootFolder, node.path);
	const collectIds = (n, ids = []) => {
		ids.push(n.id);
		for (const c of n.children) collectIds(c, ids);
		return ids;
	};
	const ids = collectIds(node);
	removeDir(folder);

	const map = readMap(rootFolder);
	for (const id of ids) {
		delete map.tickets[id];
		deleteCoordinate(id);
		map.dependencies = (map.dependencies || []).filter((d) => d.from !== id && d.to !== id);
	}
	writeMap(rootFolder, map);

	return scanRoot(root);
}

export function getTicketContent(rootId, ticketId) {
	const root = getRoot(rootId);
	const { tree } = scanRoot(root);
	const node = findNodeInTree(tree, ticketId);
	if (!node) throw new Error('Ticket not found');

	const rootFolder = getRootFolder(rootId);
	const folder = node.isRoot ? rootFolder : path.join(rootFolder, node.path);

	return {
		summary: readText(path.join(folder, CONTENT_FILES.summary)),
		aiDetails: readText(path.join(folder, CONTENT_FILES.aiDetails)),
		aiLogs: readText(path.join(folder, CONTENT_FILES.aiLogs)),
	};
}

export function setTicketContent(rootId, ticketId, content) {
	const root = getRoot(rootId);
	const { tree } = scanRoot(root);
	const node = findNodeInTree(tree, ticketId);
	if (!node) throw new Error('Ticket not found');

	const rootFolder = getRootFolder(rootId);
	const folder = node.isRoot ? rootFolder : path.join(rootFolder, node.path);

	if (content.summary !== undefined) {
		if (content.summary === null || content.summary === '') {
			const p = path.join(folder, CONTENT_FILES.summary);
			if (fs.existsSync(p)) fs.unlinkSync(p);
		} else {
			writeText(path.join(folder, CONTENT_FILES.summary), content.summary);
		}
	}
	if (content.aiDetails !== undefined) {
		if (content.aiDetails === null || content.aiDetails === '') {
			const p = path.join(folder, CONTENT_FILES.aiDetails);
			if (fs.existsSync(p)) fs.unlinkSync(p);
		} else {
			writeText(path.join(folder, CONTENT_FILES.aiDetails), content.aiDetails);
		}
	}
	if (content.aiLogs !== undefined) {
		if (content.aiLogs === null || content.aiLogs === '') {
			const p = path.join(folder, CONTENT_FILES.aiLogs);
			if (fs.existsSync(p)) fs.unlinkSync(p);
		} else {
			writeText(path.join(folder, CONTENT_FILES.aiLogs), content.aiLogs);
		}
	}

	return getTicketContent(rootId, ticketId);
}

export function getDependencies(rootId) {
	const root = getRoot(rootId);
	const rootFolder = getRootFolder(rootId);
	return readMap(rootFolder).dependencies || [];
}

export function addDependency(rootId, from, to, message = '') {
	const root = getRoot(rootId);
	const rootFolder = getRootFolder(rootId);
	const map = readMap(rootFolder);
	if (from === to) throw new Error('Self dependency not allowed');
	if (!map.tickets[from] || !map.tickets[to]) throw new Error('Invalid ticket ids');
	const exists = (map.dependencies || []).some((d) => d.from === from && d.to === to);
	if (!exists) {
		map.dependencies.push({ from, to, message });
		writeMap(rootFolder, map);
	}
	return map.dependencies;
}

export function updateDependency(rootId, from, to, message) {
	const root = getRoot(rootId);
	const rootFolder = getRootFolder(rootId);
	const map = readMap(rootFolder);
	const dep = (map.dependencies || []).find((d) => d.from === from && d.to === to);
	if (!dep) throw new Error('Dependency not found');
	dep.message = message;
	writeMap(rootFolder, map);
	return map.dependencies;
}

export function removeDependency(rootId, from, to) {
	const root = getRoot(rootId);
	const rootFolder = getRootFolder(rootId);
	const map = readMap(rootFolder);
	map.dependencies = (map.dependencies || []).filter((d) => !(d.from === from && d.to === to));
	writeMap(rootFolder, map);
	return map.dependencies;
}

export function buildTreeResponse(rootId) {
	const root = getRoot(rootId);
	if (!root) throw new Error('Root not found');
	const { tree, map } = scanRoot(root, { repair: false });
	const coords = getCoordinatesForRoot(rootId);
	const coordMap = Object.fromEntries(coords.map((c) => [c.ticket_id, c]));

	const applyCoords = (node) => {
		if (!node.isRoot && coordMap[node.id]) {
			const c = coordMap[node.id];
			node.geometry = { x: c.x, y: c.y, w: c.w, h: c.h };
		}
		node.children = node.children.map(applyCoords);
		return node;
	};

	return {
		root,
		tree: applyCoords(tree),
		map,
	};
}

export function exportProject(rootId, targetPath) {
	const root = getRoot(rootId);
	if (!root) throw new Error('Root not found');
	const source = resolveRootFolderPath(root);
	if (!fs.existsSync(source)) throw new Error('Project folder not found');
	const dest = plannerWorkspacePath(targetPath);
	copyDir(source, dest);
	return { success: true, path: dest };
}

export function importProject(sourcePath, titleOverride = null) {
	const absPath = path.resolve(sourcePath);
	if (!fs.existsSync(absPath)) throw new Error('Source path not found');
	const workspace = resolveExistingWorkspace(absPath);
	if (isProjectPathRegistered(absPath) || isProjectPathRegistered(workspace)) {
		throw new Error('This folder is already registered as a project');
	}

	fs.mkdirSync(workspace, { recursive: true });

	let meta = readMeta(workspace, true);
	const id = meta?.id || generateId();
	if (!meta) {
		writeMeta(workspace, { id }, true);
	}

	if (!fs.existsSync(path.join(workspace, 'map.json'))) {
		writeMap(workspace, { tickets: {}, dependencies: [] });
	}

	const title = titleOverride || prettyTitleFromPath(workspace);

	writeProjectReadme(workspace, title);
	insertRoot({ id, title, folderPath: workspace });
	ensurePlannerDataDir(workspace);
	return scanRoot(getRoot(id), { repair: true });
}

export function syncMetaFromDisk(rootId) {
	const root = getRoot(rootId);
	if (!root) return null;
	return scanRoot(root, { repair: true });
}

function persistTreeGeometry(rootId, tree) {
	const rootFolder = getRootFolder(rootId);
	const walk = (node) => {
		if (!node.isRoot && node.geometry) {
			writeMeta(path.join(rootFolder, node.path), { id: node.id, ...node.geometry, color: node.color }, false);
			upsertCoordinate({ ticketId: node.id, rootId, ...node.geometry });
		}
		for (const child of node.children || []) walk(child);
	};
	walk(tree);
}

export function normalizeLayout(rootId) {
	const root = getRoot(rootId);
	if (!root) throw new Error('Root not found');
	const { tree, map } = scanRoot(root, { repair: true });
	layoutTree(tree, map.dependencies || []);
	persistTreeGeometry(rootId, tree);
	return buildTreeResponse(rootId);
}

export { getRootFolderForTicket };
