# Save the progress of a run as a log

A run has a small record with its status, and a log to which each save adds only what is new. Its state is put together from the log when the run goes on. Saving the whole state each time was simpler, and Lyen did that first, but the work grew with the square of the length: 40 tool calls took 7.1 ms of overhead instead of 2.5. The price is paid by very short runs, which now write twice (an answer without tools went from 0.016 to 0.023 ms).

## Consequences

- Finished pieces are marked with `item` or kept in a `book`, and never change afterwards, because a change would not be saved.
- Each process that goes on with a run writes under a later turn, so one that was wrongly taken for dead does no harm.
- A gap in the log is an error, and never a silent start from the beginning.
