export default function GdEditor({ variables, showTypes, onShowTypesChange, onChange }) {
  const setValue = (index, value) => {
    onChange(variables.map((item, i) => (i === index ? { ...item, value } : item)));
  };

  return (
    <div className="gd-editor">
      <label className="gd-type-toggle">
        <input
          type="checkbox"
          checked={showTypes}
          onChange={(e) => onShowTypesChange(e.target.checked)}
        />
        Show types
      </label>
      {variables.length === 0 ? (
        <div className="data-empty muted">No root-level variables with default values</div>
      ) : (
        <div className="sheet-wrap">
          <table className="sheet gd-sheet">
            <thead>
              <tr>
                <th>Variable</th>
                <th>Value</th>
                {showTypes && <th>Type</th>}
              </tr>
            </thead>
            <tbody>
              {variables.map((item, index) => (
                <tr key={`${item.name}-${index}`}>
                  <td className="gd-name">{item.name}</td>
                  <td>
                    <input
                      value={item.value}
                      onChange={(e) => setValue(index, e.target.value)}
                      spellCheck={false}
                    />
                  </td>
                  {showTypes && <td className="gd-type">{item.type || ''}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
