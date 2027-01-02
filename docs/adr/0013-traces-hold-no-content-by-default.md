# Traces hold no content by default

Traces and metrics have names, durations, tokens and cost, but no prompts, answers, inputs or results, until the user sets `content`. Those texts hold personal data, and traces usually go to another company. The price is that a trace says little about why a model did something until that option is set. It can be a function that cleans every text first. If that function throws, nothing is sent.
