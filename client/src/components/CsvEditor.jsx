import { useEffect, useRef, useState } from 'react';

const EXTRA_ROWS = 24;
const INITIAL_RENDER_ROWS = 120;
const ROW_CHUNK_SIZE = 120;

function padRow(row, width) {
  const next = (row || []).slice(0, width).map((cell) => (cell == null ? '' : String(cell)));
  while (next.length < width) next.push('');
  return next;
}

function trimTrailingRows(rows) {
  let end = rows.length;
  while (end && rows[end - 1].every((cell) => String(cell).trim() === '')) {
    end -= 1;
  }
  return end === rows.length ? rows : rows.slice(0, end);
}

function isBooleanCell(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  return normalized === 'true' || normalized === 'false';
}

function isBooleanColumn(rows, index) {
  const sampleCount = Math.min(rows.length, 120);
  for (let rowIndex = 0; rowIndex < sampleCount; rowIndex += 1) {
    if (isBooleanCell(rows[rowIndex]?.[index])) return true;
  }
  return false;
}

function CellEditor({ value, onChange, ariaLabel }) {

  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={2}
      spellCheck={false}
      aria-label={ariaLabel}
    />
  );
}

export default function CsvEditor({ headers, rows, onChange }) {
  const cols = Math.max(headers.length, 1);
  const headerCells = padRow(headers.length ? headers : [''], cols);
  const displayCount = rows.length + EXTRA_ROWS;
  const booleanColumns = headerCells.map((_, index) => isBooleanColumn(rows, index));
  const [renderedRowCount, setRenderedRowCount] = useState(() =>
    Math.min(displayCount, INITIAL_RENDER_ROWS),
  );
  const sheetWrapRef = useRef(null);
  const loadMoreRef = useRef(null);

  useEffect(() => {
    setRenderedRowCount((current) => Math.min(current, displayCount));
  }, [displayCount]);

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    const root = sheetWrapRef.current;
    if (!sentinel || !root || renderedRowCount >= displayCount) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setRenderedRowCount(displayCount);
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setRenderedRowCount((current) => Math.min(current + ROW_CHUNK_SIZE, displayCount));
      },
      { root, rootMargin: '800px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [displayCount, renderedRowCount]);

  const emit = (nextHeaders, nextRows) => {
    onChange(nextHeaders, trimTrailingRows(nextRows));
  };

  const setHeader = (index, value) => {
    const next = headerCells.slice();
    next[index] = value;
    emit(next, rows);
  };

  const setCell = (rowIndex, colIndex, value) => {
    const next = rows.slice();
    while (next.length <= rowIndex) next.push(padRow([], cols));
    const row = padRow(next[rowIndex], cols);
    row[colIndex] = value;
    next[rowIndex] = row;
    emit(headerCells, next);
  };

  const displayRow = (index) => (index < rows.length ? padRow(rows[index], cols) : padRow([], cols));

  if (!headers.length && !rows.length) {
    return <div className="data-empty muted">Empty CSV</div>;
  }

  return (
    <div className="sheet-wrap" ref={sheetWrapRef}>
      <table className="sheet">
        <thead>
          <tr>
            <th className="sheet-gutter">1</th>
            {headerCells.map((cell, i) => (
              <th className={booleanColumns[i] ? 'sheet-boolean-header' : undefined} key={i}>
                <CellEditor
                  value={cell}
                  onChange={(value) => setHeader(i, value)}
                  ariaLabel={`Column ${i + 1} header`}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.min(renderedRowCount, displayCount) }, (_, rowIndex) => (
            <tr key={rowIndex}>
              <th className="sheet-gutter">{rowIndex + 2}</th>
              {displayRow(rowIndex).map((cell, colIndex) => (
                <td className={booleanColumns[colIndex] ? 'sheet-boolean-cell' : undefined} key={colIndex}>
                  {isBooleanCell(cell) ? (
                    <input
                      className="sheet-checkbox"
                      type="checkbox"
                      checked={String(cell).trim().toLowerCase() === 'true'}
                      onChange={(e) => setCell(rowIndex, colIndex, e.target.checked ? 'true' : 'false')}
                      aria-label={`Row ${rowIndex + 2}, column ${colIndex + 1}`}
                    />
                  ) : (
                    <CellEditor
                      value={cell}
                      onChange={(value) => setCell(rowIndex, colIndex, value)}
                      ariaLabel={`Row ${rowIndex + 2}, column ${colIndex + 1}`}
                    />
                  )}
                </td>
              ))}
            </tr>
          ))}
          {renderedRowCount < displayCount && (
            <tr className="sheet-load-more-row">
              <td ref={loadMoreRef} colSpan={cols + 1} aria-hidden="true" />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
