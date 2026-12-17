import { marked } from 'marked';
import DOMPurify from 'dompurify';

const cache = new Map();
const CACHE_LIMIT = 400;

export function renderMarkdown(text, emptyHtml = '<p class="empty-md">Empty</p>') {
  if (!text) return emptyHtml;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  const html = DOMPurify.sanitize(marked.parse(text));
  if (cache.size >= CACHE_LIMIT) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
  cache.set(text, html);
  return html;
}
