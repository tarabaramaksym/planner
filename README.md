# Planner

A visual board for planning projects with cards. Every card is a real folder with files behind the scenes, so I can edit the plan on the board while AI agents edit the same files directly.

![Planner demo](docs/planner-demo.gif)

I made it because I work with several agents at once, and we needed one plan that both sides can read and change. I use it to plan my game, which has over 400 tickets in it.

Built with React, Node.js and SQLite.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:4720, click **+** next to Projects and pick a project folder. Planner makes a `planner_workspace` folder inside it, with a readme that tells AI agents how to read and edit the plan.
