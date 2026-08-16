import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function FolderPicker({ initialPath, onSelect, onClose }) {
  const [current, setCurrent] = useState(initialPath || '');
  const [listing, setListing] = useState({ path: '', parent: null, dirs: [] });
  const [error, setError] = useState(null);

  const load = async (p) => {
    try {
      setError(null);
      const data = await api.browseFs(p);
      setListing(data);
      setCurrent(data.path);
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    load(initialPath || '');
  }, []);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <h2>Select folder</h2>
        <div className="folder-picker-path">{listing.path || 'Drives'}</div>
        {error && <p className="form-hint" style={{ color: '#a33' }}>{error}</p>}
        <div className="folder-picker-list">
          {listing.parent !== null && listing.parent !== undefined && (
            <button className="folder-picker-item" onClick={() => load(listing.parent)}>
              ..
            </button>
          )}
          {listing.dirs.map((dir) => (
            <button
              key={dir.path}
              className="folder-picker-item"
              onDoubleClick={() => load(dir.path)}
              onClick={() => setCurrent(dir.path)}
            >
              {dir.name}
            </button>
          ))}
          {listing.dirs.length === 0 && (
            <div className="form-hint">No subfolders</div>
          )}
        </div>
        <p className="form-hint">Double-click a folder to open it. Select uses the current path.</p>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!current}
            onClick={() => onSelect(current)}
          >
            Select this folder
          </button>
        </div>
      </div>
    </div>
  );
}
