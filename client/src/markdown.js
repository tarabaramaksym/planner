import { marked } from 'marked';
import DOMPurify from 'dompurify';

export function renderMarkdown(text, emptyHtml = '<p class="empty-md">Empty</p>') {
  if (!text) return emptyHtml;
  return DOMPurify.sanitize(marked.parse(text));
}
