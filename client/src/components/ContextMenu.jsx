import { useEffect } from 'react';
import ColorSwatches from './ColorSwatches.jsx';

export default function ContextMenu({ x, y, items, onClose }) {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <ul
      className="context-menu"
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item) =>
        item.swatches ? (
          <li key={item.label} className="context-swatches">
            <ColorSwatches
              value={item.value}
              onChange={(color) => {
                item.onPick(color);
                onClose();
              }}
            />
          </li>
        ) : (
          <li
            key={item.label}
            className={item.danger ? 'danger' : ''}
            onClick={() => {
              item.onClick();
              onClose();
            }}
          >
            {item.label}
          </li>
        )
      )}
    </ul>
  );
}
