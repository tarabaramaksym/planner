import { TICKET_COLORS } from '../constants.js';

export default function ColorSwatches({ value, onChange }) {
  return (
    <div className="color-swatches">
      {TICKET_COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          className={`color-dot color-${c.id}${value === c.id ? ' active' : ''}`}
          title={c.label}
          onClick={(e) => {
            e.stopPropagation();
            onChange(c.id);
          }}
        />
      ))}
    </div>
  );
}
