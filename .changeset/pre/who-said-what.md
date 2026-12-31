---
'@lyen/core': minor
---

Several people can talk in one conversation: `app.say` takes an `author`, and the model learns who said what in a form that nobody can fake in a text. `app.answer` takes the `time` of a pause, which `app.listen` now tells, so that a late answer cannot count for a later question. `takeLease` gives one of several processes the sole right to work on something.
