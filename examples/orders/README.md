# Orders with a graph and a workflow

A graph that checks an order in parallel, and a workflow that waits for the payment.

Neither of them needs a model. Agents can call both, because they are tools.

- **The graph** checks the stock of all items and adds up the price at the same time. Only one of `accept` and `refuse` runs.
- **The workflow** waits for the event `paid` with the right order, for up to a day. A run that waits holds no process.
- The data of each stage is typed by the one before it, so a mail without `to` does not compile.

## Output

```txt
Mail to ada@shop.example: Please pay $1
{ accepted: true }
Mail to ada@shop.example: Something is sold out
{ accepted: false }
Mail to ada@shop.example: Thank you for $1
```
