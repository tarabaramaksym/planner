import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import ColorSwatches from './ColorSwatches.jsx';

const TICKET_TABS = [
  { key: 'summary', label: 'Summary' },
  { key: 'aiDetails', label: 'AI Details' },
  { key: 'aiLogs', label: 'AI Logs' },
];

const ROOT_TABS = [
  { key: 'summary', label: 'Description' },
  { key: 'aiDetails', label: 'AI Overview' },
  { key: 'aiLogs', label: 'AI Logs' },
];

export default function Inspector({
  selectedTicket,
  rootId,
  map,
  dependencies,
  onContentSave,
  onDependencyUpdate,
  onDependencyRemove,
  onAddTicket,
  onDeleteTicket,
  onColorChange,
}) {
  const [tab, setTab] = useState('summary');
  const [content, setContent] = useState({ summary: '', aiDetails: '', aiLogs: '' });
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const saveTimer = useRef(null);
  const pendingRef = useRef(null);
  const onSaveRef = useRef(onContentSave);
  onSaveRef.current = onContentSave;

  const flushSave = () => {
    clearTimeout(saveTimer.current);
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (pending) onSaveRef.current(pending.ticketId, { [pending.key]: pending.value || null });
  };

  const scheduleSave = (ticketId, key, value) => {
    pendingRef.current = { ticketId, key, value };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (pending) onSaveRef.current(pending.ticketId, { [pending.key]: pending.value || null });
    }, 350);
  };

  useEffect(() => {
    setConfirmDelete(false);
    flushSave();
    if (!selectedTicket || !rootId) return undefined;
    let cancelled = false;
    setLoading(true);
    api
      .getContent(selectedTicket.id, rootId)
      .then((c) => {
        if (cancelled) return;
        setContent(c);
        setDraft(c[tab] || '');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTicket?.id, rootId]);

  useEffect(() => {
    flushSave();
    setDraft(content[tab] || '');
  }, [tab]);

  useEffect(() => () => flushSave(), []);

  if (!selectedTicket) {
    return (
      <aside className="panel panel-right">
        <div className="panel-header">Inspector</div>
        <div className="panel-body empty-state">Select a ticket</div>
      </aside>
    );
  }

  const tabs = selectedTicket.isRoot ? ROOT_TABS : TICKET_TABS;
  const ticketDepsOut = selectedTicket.isRoot
    ? []
    : dependencies.filter((d) => d.from === selectedTicket.id);
  const ticketDepsIn = selectedTicket.isRoot
    ? []
    : dependencies.filter((d) => d.to === selectedTicket.id);

  const handleDraftChange = (value) => {
    setDraft(value);
    setContent((prev) => ({ ...prev, [tab]: value }));
    scheduleSave(selectedTicket.id, tab, value);
  };

  return (
    <aside className="panel panel-right">
      <div className="panel-header">
        <span>{selectedTicket.title}</span>
      </div>
      <div className="panel-body">
        <div className="inspector-actions">
          <button className="btn" onClick={() => onAddTicket(selectedTicket.id)}>
            {selectedTicket.isRoot ? 'Add card' : 'Add child'}
          </button>
          {confirmDelete ? (
            <>
              <button className="btn btn-danger" onClick={() => onDeleteTicket(selectedTicket.id)}>
                Confirm
              </button>
              <button className="btn" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
              {selectedTicket.isRoot ? 'Remove project' : 'Delete'}
            </button>
          )}
        </div>

        {!selectedTicket.isRoot && (
          <div className="inspector-section">
            <h3>Color</h3>
            <ColorSwatches
              value={selectedTicket.color || 'white'}
              onChange={(color) => onColorChange(selectedTicket.id, color)}
            />
          </div>
        )}

        <div className="inspector-section">
          <div className="inspector-tabs">
            {tabs.map((t) => (
              <button
                key={t.key}
                className={`inspector-tab ${tab === t.key ? 'active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          {loading ? (
            <div className="empty-state">Loading...</div>
          ) : (
            <div className="inspector-editor">
              <textarea
                value={draft}
                placeholder="Write markdown…"
                onChange={(e) => handleDraftChange(e.target.value)}
              />
            </div>
          )}
        </div>

        {!selectedTicket.isRoot && (
          <>
            <div className="inspector-section">
              <h3>Depends on</h3>
              <ul className="dep-list">
                {ticketDepsOut.map((dep) => (
                  <li key={`${dep.from}-${dep.to}`} className="dep-item">
                    <strong>{map.tickets[dep.to]?.title || dep.to}</strong>
                    <input
                      value={dep.message || ''}
                      placeholder="Why this dependency?"
                      onChange={(e) => onDependencyUpdate(dep.from, dep.to, e.target.value)}
                    />
                    <button
                      className="btn btn-danger"
                      style={{ marginTop: 4 }}
                      onClick={() => onDependencyRemove(dep.from, dep.to)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
                {ticketDepsOut.length === 0 && (
                  <li className="muted">No outgoing dependencies</li>
                )}
              </ul>
            </div>

            <div className="inspector-section">
              <h3>Required by</h3>
              <ul className="dep-list">
                {ticketDepsIn.map((dep) => (
                  <li key={`${dep.from}-${dep.to}`} className="dep-item">
                    <strong>{map.tickets[dep.from]?.title || dep.from}</strong>
                    <div className="muted">{dep.message}</div>
                  </li>
                ))}
                {ticketDepsIn.length === 0 && (
                  <li className="muted">Nothing depends on this</li>
                )}
              </ul>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
