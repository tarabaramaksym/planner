import { useState } from 'react';
import FolderPicker from './FolderPicker.jsx';

export default function SettingsModal({
  activeRootId,
  roots,
  onClose,
  onExport,
  onImport,
}) {
  const [exportPath, setExportPath] = useState('');
  const [importPath, setImportPath] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [message, setMessage] = useState('');
  const [picker, setPicker] = useState(null);

  const handleExport = async () => {
    if (!activeRootId || !exportPath) return;
    try {
      await onExport(activeRootId, exportPath);
      setMessage('Copied into planner_workspace in that folder');
    } catch (e) {
      setMessage(e.message);
    }
  };

  const handleImport = async () => {
    if (!importPath) return;
    try {
      await onImport(importPath, importTitle || undefined);
      setMessage('Project linked');
    } catch (e) {
      setMessage(e.message);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>

        <label>Link an existing project</label>
        <div className="path-row">
          <input
            value={importPath}
            onChange={(e) => setImportPath(e.target.value)}
            placeholder="Select the project folder"
          />
          <button className="btn" type="button" onClick={() => setPicker('import')}>
            Browse
          </button>
        </div>
        <label>Optional title override</label>
        <input
          value={importTitle}
          onChange={(e) => setImportTitle(e.target.value)}
          placeholder="Leave empty to use folder name"
        />
        <button className="btn" onClick={handleImport}>
          Link project
        </button>
        <p className="form-hint">
          Pick the repo/project folder. Planner looks for planner_workspace inside it.
        </p>

        <hr className="hr" />

        <label>Export copy into another project folder</label>
        <div className="path-row">
          <input
            value={exportPath}
            onChange={(e) => setExportPath(e.target.value)}
            placeholder="Select destination project folder"
          />
          <button className="btn" type="button" onClick={() => setPicker('export')}>
            Browse
          </button>
        </div>
        <button className="btn" onClick={handleExport} disabled={!activeRootId}>
          Export copy
        </button>
        <p className="form-hint">Writes destination/planner_workspace.</p>

        {roots?.length > 0 && (
          <>
            <hr className="hr" />
            <label>Registered projects</label>
            <ul className="registered-projects">
              {roots.map((root) => (
                <li key={root.id}>
                  <strong>{root.title}</strong>
                  <span>{root.target_path || root.folder_path}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {message && <p className="settings-msg">{message}</p>}

        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {picker && (
        <FolderPicker
          initialPath={picker === 'import' ? importPath : exportPath}
          onClose={() => setPicker(null)}
          onSelect={(p) => {
            if (picker === 'import') setImportPath(p);
            if (picker === 'export') setExportPath(p);
            setPicker(null);
          }}
        />
      )}
    </div>
  );
}
