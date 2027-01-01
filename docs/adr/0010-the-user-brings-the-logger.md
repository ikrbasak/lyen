# The user brings a Pino logger

`log` is required in `start`, and its type is the part of Pino that Lyen uses. A framework that goes on with runs in the background has to say somewhere what went wrong, and an optional logger would hide exactly those failures. Required and brought by the user means that the format, level and destination are those of the app, and Lyen needs no package or settings for it.
