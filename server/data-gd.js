function isIdentStart(ch) {
  return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_';
}

function isIdent(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function skipWs(text, i) {
  while (i < text.length && /[ \t]/.test(text[i])) i += 1;
  return i;
}

function readIdent(text, i) {
  if (!isIdentStart(text[i] || '')) return null;
  let j = i + 1;
  while (j < text.length && isIdent(text[j])) j += 1;
  return { value: text.slice(i, j), end: j };
}

function skipString(text, i) {
  const q = text[i];
  if (q !== '"' && q !== "'") return i;
  if (text.slice(i, i + 3) === q + q + q) {
    const end = text.indexOf(q + q + q, i + 3);
    return end === -1 ? text.length : end + 3;
  }
  let j = i + 1;
  while (j < text.length) {
    if (text[j] === '\\') {
      j += 2;
      continue;
    }
    if (text[j] === q) return j + 1;
    j += 1;
  }
  return text.length;
}

function consumeAnnotation(text, i) {
  i = skipWs(text, i);
  if (text[i] !== '@') return null;
  let j = i + 1;
  const name = readIdent(text, j);
  if (!name) return null;
  j = skipWs(text, name.end);
  if (text[j] === '(') {
    let depth = 1;
    j += 1;
    while (j < text.length && depth) {
      if (text[j] === '"' || text[j] === "'") {
        j = skipString(text, j);
        continue;
      }
      if (text[j] === '(') depth += 1;
      else if (text[j] === ')') depth -= 1;
      j += 1;
    }
  }
  return j;
}

function consumeExportPrefix(text, i) {
  i = skipWs(text, i);
  const ident = readIdent(text, i);
  if (!ident || ident.value !== 'export') return null;
  let j = skipWs(text, ident.end);
  if (text[j] === '(') {
    let depth = 1;
    j += 1;
    while (j < text.length && depth) {
      if (text[j] === '"' || text[j] === "'") {
        j = skipString(text, j);
        continue;
      }
      if (text[j] === '(') depth += 1;
      else if (text[j] === ')') depth -= 1;
      j += 1;
    }
  }
  return j;
}

function lineIndent(line) {
  const match = line.match(/^[ \t]*/);
  return match ? match[0].length : 0;
}

function isRootDeclLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return false;
  return lineIndent(line) === 0;
}

function findValueEnd(source, start) {
  let i = start;
  let depth = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"' || ch === "'") {
      i = skipString(source, i);
      continue;
    }
    if (ch === '#') break;
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
      i += 1;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) break;
      depth -= 1;
      i += 1;
      continue;
    }
    if (depth === 0 && (ch === '\n' || ch === '\r' || ch === ';')) break;
    i += 1;
  }
  while (i > start && /[ \t]/.test(source[i - 1])) i -= 1;
  return i;
}

function parseDeclaration(source, start) {
  let i = skipWs(source, start);
  while (true) {
    const nextAnn = consumeAnnotation(source, i);
    if (nextAnn == null) break;
    i = skipWs(source, nextAnn);
  }
  const exportEnd = consumeExportPrefix(source, i);
  if (exportEnd != null) i = skipWs(source, exportEnd);

  const staticIdent = readIdent(source, i);
  if (staticIdent?.value === 'static') {
    i = skipWs(source, staticIdent.end);
  }

  const kindIdent = readIdent(source, i);
  if (!kindIdent || (kindIdent.value !== 'var' && kindIdent.value !== 'const')) return null;
  i = skipWs(source, kindIdent.end);

  const nameIdent = readIdent(source, i);
  if (!nameIdent) return null;
  i = skipWs(source, nameIdent.end);

  let type = '';
  if (source[i] === ':') {
    if (source[i + 1] === '=') {
      i += 2;
    } else {
      i += 1;
      const typeStart = skipWs(source, i);
      let typeEnd = typeStart;
      let depth = 0;
      while (typeEnd < source.length) {
        const ch = source[typeEnd];
        if (ch === '"' || ch === "'") {
          typeEnd = skipString(source, typeEnd);
          continue;
        }
        if (ch === '[' || ch === '(') {
          depth += 1;
          typeEnd += 1;
          continue;
        }
        if (ch === ']' || ch === ')') {
          depth -= 1;
          typeEnd += 1;
          continue;
        }
        if (depth === 0 && (ch === '=' || ch === '\n' || ch === '\r' || ch === '#')) break;
        typeEnd += 1;
      }
      type = source.slice(typeStart, typeEnd).trim();
      i = skipWs(source, typeEnd);
      if (source[i] === ':' && source[i + 1] === '=') i += 2;
      else if (source[i] === '=') i += 1;
      else return null;
    }
  } else if (source[i] === '=') {
    i += 1;
  } else {
    return null;
  }

  i = skipWs(source, i);
  if (i >= source.length || source[i] === '#' || source[i] === '\n' || source[i] === '\r') {
    return null;
  }

  const valueStart = i;
  const valueEnd = findValueEnd(source, valueStart);
  if (valueEnd <= valueStart) return null;

  return {
    name: nameIdent.value,
    type,
    value: source.slice(valueStart, valueEnd).trim(),
    valueStart,
    valueEnd,
  };
}

export function parseRootVariables(source) {
  const text = source == null ? '' : String(source);
  const variables = [];
  const lines = text.split('\n');
  let offset = 0;
  let skipUntilIndent = null;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const indent = lineIndent(line);
    const trimmed = line.trim();
    const lineStart = offset;

    if (skipUntilIndent != null) {
      if (trimmed && indent <= skipUntilIndent && !trimmed.startsWith('#')) {
        skipUntilIndent = null;
      } else {
        offset += line.length + 1;
        continue;
      }
    }

    if (!isRootDeclLine(line)) {
      offset += line.length + 1;
      continue;
    }

    if (
      /^(func|class|enum|signal)\b/.test(trimmed) ||
      trimmed.startsWith('class_name ') ||
      trimmed.startsWith('extends ')
    ) {
      if (/^(func|class|enum)\b/.test(trimmed) && trimmed.endsWith(':')) {
        skipUntilIndent = 0;
      }
      offset += line.length + 1;
      continue;
    }

    const parsed = parseDeclaration(text, lineStart);
    if (parsed) variables.push(parsed);

    offset += line.length + 1;
  }

  return { variables };
}

export function applyRootVariableValues(source, valuesByName) {
  const text = source == null ? '' : String(source);
  const { variables } = parseRootVariables(text);
  const replacements = [];
  for (const variable of variables) {
    if (!Object.prototype.hasOwnProperty.call(valuesByName, variable.name)) continue;
    replacements.push({
      start: variable.valueStart,
      end: variable.valueEnd,
      text: String(valuesByName[variable.name] ?? ''),
    });
  }
  replacements.sort((a, b) => b.start - a.start);
  let out = text;
  for (const item of replacements) {
    out = out.slice(0, item.start) + item.text + out.slice(item.end);
  }
  return out;
}
