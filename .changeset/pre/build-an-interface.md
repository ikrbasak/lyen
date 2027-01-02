---
'@lyen/core': minor
'@lyen/evals': minor
---

More of what an interface of your own needs:

- `app.named(name)` finds a tool, agent or workflow by a name that is only known while the app runs, and runs, queues, answers, follows or restarts it. The input is checked against its schema.
- `app.about(name)` tells the models, instructions, guards, limits and answer of an agent, and the input of every part.
- `memory.notes` reads, corrects and removes what agents have noted about a person, and `memory.threads.all()` lists the conversations of everyone.
- `app.crons.run(id)` queues the run of a schedule now, `app.crons.get(id)` reads one schedule, and both it and `list` have the `last` time with its run. The runs of schedules have the label `cron`, also in traces.
- `monitor.get(run)` reads the scores of one run. Scores from before this version are only in `list`.
