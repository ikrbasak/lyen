# Score an agent

Cases with expected answers, scorers, and an exit code for CI.

Each case is one run of the agent. `includes` looks for the expected text, and `calls` checks that the agent used its tool.

- The agent does not know Spain, so that case gets no point. The report still passes, because `min` asks for 60 %.
- A scorer that needs a field which the cases do not have is a compile error.
- The exit code is 1 if the report did not pass, so CI can run this file as it is.

## Output

```txt
Capitals: passed

| input | Includes | Calls |
| --- | ---: | ---: |
| France | 1.00 | 1.00 |
| Italy | 1.00 | 1.00 |
| Spain | 0.00 | 1.00 |
| **average** | **0.67** | **1.00** |
```
