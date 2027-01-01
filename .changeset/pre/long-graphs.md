---
'@lyen/core': minor
---

Graphs, lists and tools can have thousands of parts. Each save now writes only what is new, and not all results so far, so the time and the size grow with the number of parts and no longer with its square. A graph of 4,000 nodes in a row takes 0.1 seconds instead of 7, and 4,000 parallel parts that save their own progress no longer run out of memory. Building long graphs and workflows is as fast.

Progress that an earlier version saved still works. The other way around it does not: a process with an earlier version cannot go on with a run that this version has saved. It reports that the progress is incomplete and leaves the run alone, so update all workers that share a store.
