# {{title}}

This is a `planner_workspace` folder inside a real project. Tickets are nested folders here. The planner watches these files.

## Layout

```
planner_workspace/         this folder, at the root of the target project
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

planner_data/              sibling of planner_workspace — Data tab
  group-name/
    meta.json              {} or { "path" } or { "files": [...] }
    local.csv              optional local files
    nested/
```

## map.json

```json
{
  "tickets": {
    "<uuid>": { "title": "Auth Service", "path": "auth-service" }
  },
  "dependencies": [
    { "from": "<uuid>", "to": "<uuid>", "message": "why" }
  ]
}
```

`from` depends on `to`. `path` is relative to this planner_workspace folder.

## Rules for AI

- Read `map.json` before changing structure or dependencies.
- Do not invent ticket ids. Create a folder; the planner assigns an id and updates `map.json`.
- To add a ticket: create a nested folder (`kebab-case`). Optional markdown files. Skip `meta.json` unless it already exists.
- To add a dependency: look up ids in `map.json` and append to `dependencies`.
- Do not put layout or coordinates in `map.json`. Ignore `x,y,w,h` in `meta.json`.
- Missing markdown files mean empty content.

## Data

`planner_data/` sits next to `planner_workspace/`. The Data tab lists `.csv`, `.json`, and `.gd` files from each group folder plus any external files that folder's `meta.json` points at. Other types (including `.md`) are ignored.

`meta.json` is only read inside `planner_data`. Paths are relative to the target project root:

```json
{}
```

```json
{ "path": "configs" }
```

```json
{ "files": ["data/items.csv", "data/stats.json"] }
```

External folders are shown as a virtual tree; files are not copied in. Local files in the same group are merged into that tree. Do not treat `planner_data` as a ticket.
