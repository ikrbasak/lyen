# Go on after a crash

A worker is killed in the middle of a run, and another one finishes it.

The two workers are separate processes that share a SQLite file. The first one kills itself after the second step.

- Each `step` is saved once it is done, so the second worker does only what is left.
- A worker holds a run with a lease. When it stops renewing it, the next worker takes the run. The lease is 1 second here, so the example does not take long.
- With `@lyen/postgres` or `@lyen/redis`, the workers can be on different machines.

## Output

```txt
Process one writes the numbers
Process one writes the charts
Process one is killed
Process two writes the text
The report is ready
```
