# A conversation is a queue of messages

`app.say` adds a message to a conversation and does not start a run directly. The messages of one conversation are numbered by the store and handled in that order, by one run at a time, in whichever process is free. People on chat platforms send several messages in a row, and platforms deliver the same one twice, so starting a run for each would answer out of order or twice.

A message is never taken as the answer to a question that a run has asked, even if it is the only one open. A "yes" that was meant for something else would otherwise approve a payment. Answers go through `app.answer`, with the id of the run and, to be sure, the time of the question.
