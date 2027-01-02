# A support agent

An agent that looks up orders, and asks a person before it pays back a large sum.

A customer wants their money back. The agent finds the order and calls `refund`, and the run pauses because the sum is over the limit. It goes on when someone says yes.

- **The model never chooses the customer.** `session` comes with each run, and the tools read it from `deps`.
- **The approval comes before the work.** `approve` is a function, so small refunds need nobody.
- **The payment is in a `step`.** A run that goes on after a crash does not pay twice.

## Output

```txt
A person is asked: {"type":"approval","tool":"refund","name":"Refund an order","description":"Pays the money of an order back","input":{"order":"7"}}
The bank pays back $240 for order 7
Your $240 for order 7 is on its way.
```
