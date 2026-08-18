export function parseCsv(text) {
  const source = text == null ? '' : String(text).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      pushField();
      continue;
    }
    if (ch === '\n') {
      pushRow();
      continue;
    }
    if (ch === '\r') {
      if (source[i + 1] === '\n') i += 1;
      pushRow();
      continue;
    }
    field += ch;
  }

  if (inQuotes || field.length > 0 || row.length > 0) {
    pushRow();
  }

  while (rows.length && rows[rows.length - 1].every((cell) => cell === '')) {
    rows.pop();
  }

  if (!rows.length) {
    return { headers: [], rows: [] };
  }

  const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const normalized = rows.map((r) => {
    const next = r.slice();
    while (next.length < width) next.push('');
    return next;
  });

  return {
    headers: normalized[0],
    rows: normalized.slice(1),
  };
}

function csvField(value) {
  const text = value == null ? '' : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function serializeCsv(headers, rows) {
  const cols = Array.isArray(headers) ? headers : [];
  const body = Array.isArray(rows) ? rows : [];
  const width = Math.max(cols.length, ...body.map((r) => r.length), 0);
  const pad = (arr) => {
    const next = (arr || []).slice(0, width).map((cell) => (cell == null ? '' : String(cell)));
    while (next.length < width) next.push('');
    return next;
  };

  const trimmed = body.slice();
  while (trimmed.length && pad(trimmed[trimmed.length - 1]).every((cell) => cell.trim() === '')) {
    trimmed.pop();
  }

  const lines = [pad(cols).map(csvField).join(',')];
  for (const row of trimmed) {
    lines.push(pad(row).map(csvField).join(','));
  }
  return `${lines.join('\n')}\n`;
}
