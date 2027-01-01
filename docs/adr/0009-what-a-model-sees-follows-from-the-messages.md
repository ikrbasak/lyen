# What a model sees follows from the saved messages

The saved messages of a run never change. Which tools are visible, which skills are loaded, and how old results are shortened is worked out from them before each model call, and not saved. So a run that goes on after a crash shows the model the same as before, a follower in another process sees the same, and shortening loses nothing. The work is repeated at each step, so it has to stay cheap, and a variable in memory that changes what the model sees is a bug.

Shortening goes down to half of the limit at once instead of a little at each step, because each change of the beginning makes the prompt cache of the provider useless.
