# Test Project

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
- Parent `summary.md` is what this ticket *is* (purpose, current behavior). It is not a backlog.
- Gaps, missing capabilities, follow-ups, and discrete work items must be **child tickets**, not bullets in the parent summary.
- Example: do not write `Gap: project choice still uses hardcoded housing/food scores`. Create a child folder such as `generic-demand-building-policy/` and put that problem in the child's `summary.md`.
