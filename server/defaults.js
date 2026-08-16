import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { writeJson, writeText } from './utils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_PATH = path.join(__dirname, '..', 'config', 'readme-template.md');

export const README_FILENAME = 'readme.md';

export const DEFAULT_README_TEMPLATE = `# {{title}}

Planner project. Tickets are nested folders. The app watches this tree and the UI edits the same files.

## Layout

\`\`\`
map.json                 AI index — read this first
meta.json                { "id" } for this project
summary.md               optional
ai-details.md            optional
ai-logs.md               optional
ticket-name/             a ticket (title: "Ticket Name")
  meta.json              { "id", "x", "y", "w", "h" } — id is identity, x/y/w/h is layout only
  summary.md
  ai-details.md
  ai-logs.md
  child-ticket/
\`\`\`

## map.json

\`\`\`json
{
  "tickets": {
    "<uuid>": { "title": "Auth Service", "path": "auth-service" }
  },
  "dependencies": [
    { "from": "<uuid>", "to": "<uuid>", "message": "why" }
  ]
}
\`\`\`

\`from\` depends on \`to\`. \`path\` is relative to this project folder.

## Rules for AI

- Read \`map.json\` before changing structure or dependencies.
- Do not invent ticket ids. Create a folder; the planner assigns an id and updates \`map.json\`.
- To add a ticket: create a nested folder (\`kebab-case\`). Optional markdown files. Skip \`meta.json\` unless it already exists.
- To add a dependency: look up ids in \`map.json\` and append to \`dependencies\`.
- Do not put layout or coordinates in \`map.json\`. Ignore \`x,y,w,h\` in \`meta.json\`.
- Missing markdown files mean empty content.
`;

export function getReadmeTemplate(title) {
	let template = DEFAULT_README_TEMPLATE;
	if (fs.existsSync(TEMPLATE_PATH)) {
		template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
	}
	return template.replace(/\{\{title\}\}/g, title);
}

export function writeProjectReadme(absPath, title) {
	const readmePath = path.join(absPath, README_FILENAME);
	if (!fs.existsSync(readmePath)) {
		writeText(readmePath, getReadmeTemplate(title));
	}
}

export function initNewProjectFiles(absPath, id, title) {
	writeJson(path.join(absPath, 'meta.json'), { id });
	writeJson(path.join(absPath, 'map.json'), { tickets: {}, dependencies: [] });
	writeProjectReadme(absPath, title);
}
