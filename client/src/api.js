const BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export const api = {
  browseFs: (dirPath) =>
    request(`/fs?path=${encodeURIComponent(dirPath ?? '')}`),

  getConfig: () => request('/config'),

  getRoots: () => request('/roots'),
  createRoot: (title, folderPath) =>
    request('/roots', { method: 'POST', body: JSON.stringify({ title, folderPath }) }),
  getTree: (rootId) => request(`/roots/${rootId}/tree`),
  getDataTree: (rootId) => request(`/roots/${rootId}/data`),
  getDataFile: (rootId, fileId) =>
    request(`/roots/${rootId}/data/file?id=${encodeURIComponent(fileId)}`),
  setDataFile: (rootId, fileId, payload) =>
    request(`/roots/${rootId}/data/file`, {
      method: 'PUT',
      body: JSON.stringify({ id: fileId, ...payload }),
    }),
  normalize: (rootId) => request(`/roots/${rootId}/normalize`, { method: 'POST' }),

  createTicket: (rootId, parentId, title, geometry) =>
    request('/tickets', {
      method: 'POST',
      body: JSON.stringify({ rootId, parentId, title, geometry }),
    }),

  updateTicket: (id, body) =>
    request(`/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  deleteTicket: (id, rootId) =>
    request(`/tickets/${id}`, { method: 'DELETE', body: JSON.stringify({ rootId }) }),

  getContent: (id, rootId) => request(`/tickets/${id}/content?rootId=${rootId}`),
  setContent: (id, body) =>
    request(`/tickets/${id}/content`, { method: 'PUT', body: JSON.stringify(body) }),

  getDependencies: (rootId) => request(`/roots/${rootId}/dependencies`),

  addDependency: (rootId, from, to, message) =>
    request('/dependencies', {
      method: 'POST',
      body: JSON.stringify({ rootId, from, to, message }),
    }),

  updateDependency: (rootId, from, to, message) =>
    request('/dependencies', {
      method: 'PATCH',
      body: JSON.stringify({ rootId, from, to, message }),
    }),

  removeDependency: (rootId, from, to) =>
    request('/dependencies', {
      method: 'DELETE',
      body: JSON.stringify({ rootId, from, to }),
    }),

  exportProject: (rootId, targetPath) =>
    request('/export', { method: 'POST', body: JSON.stringify({ rootId, targetPath }) }),

  importProject: (sourcePath, title) =>
    request('/import', { method: 'POST', body: JSON.stringify({ sourcePath, title }) }),
};

export function connectWebSocket(onMessage) {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const host = window.location.host;
  let closed = false;
  let ws = null;
  let retry = null;

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(`${protocol}://${host}/ws`);
    ws.onmessage = (e) => {
      try {
        onMessage(JSON.parse(e.data));
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => {
      if (closed) return;
      retry = setTimeout(connect, 2000);
    };
  };

  connect();

  return {
    close() {
      closed = true;
      clearTimeout(retry);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    },
  };
}
