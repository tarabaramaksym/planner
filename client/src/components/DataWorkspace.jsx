import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { STORAGE_GD_SHOW_TYPES } from '../constants.js';
import CsvEditor from './CsvEditor.jsx';
import JsonEditor from './JsonEditor.jsx';
import GdEditor from './GdEditor.jsx';

function readShowTypes() {
  return localStorage.getItem(STORAGE_GD_SHOW_TYPES) !== 'false';
}

export default function DataWorkspace({ rootId, selectedNode, reloadToken, onError }) {
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState(null);
  const [showTypes, setShowTypes] = useState(readShowTypes);
  const saveTimer = useRef(null);
  const pendingRef = useRef(null);
  const selectedId = selectedNode?.kind === 'file' ? selectedNode.id : null;

  const flushSave = () => {
    clearTimeout(saveTimer.current);
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (!pending || !rootId) return;
    api.setDataFile(rootId, pending.fileId, pending.body).catch((e) => onError?.(e.message));
  };

  const scheduleSave = (fileId, body) => {
    pendingRef.current = { fileId, body };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (!pending || !rootId) return;
      api.setDataFile(rootId, pending.fileId, pending.body).catch((e) => onError?.(e.message));
    }, 350);
  };

  useEffect(() => {
    flushSave();
    setPayload(null);
    setJsonError(null);
    if (!rootId || !selectedId) return undefined;
    let cancelled = false;
    setLoading(true);
    api
      .getDataFile(rootId, selectedId)
      .then((data) => {
        if (cancelled) return;
        setPayload(data);
        if (data.type === 'json') {
          setJsonText(data.json || '');
          setJsonError(data.error || null);
        }
      })
      .catch((e) => {
        if (!cancelled) onError?.(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [rootId, selectedId, reloadToken]);

  useEffect(() => () => flushSave(), []);

  const handleShowTypes = (value) => {
    setShowTypes(value);
    localStorage.setItem(STORAGE_GD_SHOW_TYPES, value ? 'true' : 'false');
  };

  const handleCsvChange = (headers, rows) => {
    setPayload((prev) => (prev ? { ...prev, csv: { headers, rows } } : prev));
    scheduleSave(selectedId, { csv: { headers, rows } });
  };

  const handleJsonChange = (text) => {
    setJsonText(text);
    try {
      JSON.parse(text);
      setJsonError(null);
      scheduleSave(selectedId, { json: text });
    } catch (e) {
      setJsonError(e.message || 'Invalid JSON');
      pendingRef.current = null;
      clearTimeout(saveTimer.current);
    }
  };

  const handleGdChange = (variables) => {
    setPayload((prev) => (prev ? { ...prev, gd: { ...prev.gd, variables } } : prev));
    scheduleSave(selectedId, { gd: { variables } });
  };

  if (!selectedId) {
    return (
      <main className="data-workspace">
        <div className="data-empty-main muted">Select a file</div>
      </main>
    );
  }

  return (
    <main className="data-workspace">
      <div className="toolbar">
        <span className="toolbar-title">{selectedNode.title}</span>
      </div>
      {loading || !payload ? (
        <div className="data-empty-main muted">Loading...</div>
      ) : payload.type === 'csv' ? (
        <CsvEditor
          key={selectedId}
          headers={payload.csv?.headers || []}
          rows={payload.csv?.rows || []}
          onChange={handleCsvChange}
        />
      ) : payload.type === 'json' ? (
        <JsonEditor value={jsonText} error={jsonError} onChange={handleJsonChange} />
      ) : payload.type === 'gd' ? (
        <GdEditor
          variables={payload.gd?.variables || []}
          showTypes={showTypes}
          onShowTypesChange={handleShowTypes}
          onChange={handleGdChange}
        />
      ) : (
        <div className="data-empty-main muted">Unsupported file type</div>
      )}
    </main>
  );
}
