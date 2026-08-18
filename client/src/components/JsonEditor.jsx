export default function JsonEditor({ value, error, onChange }) {
  return (
    <div className="json-editor">
      {error && <div className="data-error">{error}</div>}
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        placeholder="{}"
      />
    </div>
  );
}
