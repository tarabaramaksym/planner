const EXTRA_ROWS = 24;

function padRow(row, width) {
  const next = (row || []).slice(0, width).map((cell) => (cell == null ? '' : String(cell)));
  while (next.length < width) next.push('');
  return next;
}

function trimTrailingRows(rows) {
  const next = rows.map((row) => row.slice());
  while (next.length && next[next.length - 1].every((cell) => String(cell).trim() === '')) {
    next.pop();
  }
  return next;
}

export default function CsvEditor({ headers, rows, onChange }) {
  const cols = Math.max(headers.length, 1);
  const headerCells = padRow(headers.length ? headers : [''], cols);
  const body = rows.map((row) => padRow(row, cols));
  const displayCount = body.length + EXTRA_ROWS;

  const emit = (nextHeaders, nextRows) => {
    onChange(nextHeaders, trimTrailingRows(nextRows));
  };

  const setHeader = (index, value) => {
    const next = headerCells.slice();
    next[index] = value;
    emit(next, body);
  };

  const setCell = (rowIndex, colIndex, value) => {
    const next = body.map((row) => row.slice());
    while (next.length <= rowIndex) next.push(padRow([], cols));
    next[rowIndex][colIndex] = value;
    emit(headerCells, next);
  };

  const displayRow = (index) => (index < body.length ? body[index] : padRow([], cols));

  if (!headers.length && !rows.length) {
    return <div className="data-empty muted">Empty CSV</div>;
  }

  return (
    <div className="sheet-wrap">
      <table className="sheet">
        <thead>
          <tr>
            <th className="sheet-gutter">1</th>
            {headerCells.map((cell, i) => (
              <th key={i}>
                <input
                  value={cell}
                  onChange={(e) => setHeader(i, e.target.value)}
                  spellCheck={false}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: displayCount }, (_, rowIndex) => (
            <tr key={rowIndex}>
              <th className="sheet-gutter">{rowIndex + 2}</th>
              {displayRow(rowIndex).map((cell, colIndex) => (
                <td key={colIndex}>
                  <input
                    value={cell}
                    onChange={(e) => setCell(rowIndex, colIndex, e.target.value)}
                    spellCheck={false}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
