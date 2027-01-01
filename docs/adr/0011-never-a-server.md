# Lyen is a library, and never a server

Lyen has no HTTP server, REST API, auth, deployers or studio. Each of them makes choices that an app has already made, and a framework that owns the server also owns auth, which it cannot know. What others need a server for works as a function instead: `respond` in `@lyen/ai-sdk` returns a `Response`, and MCP, A2A and the chat platforms take a `Request` and return a `Response`, so they fit in any server.

The consequence is a duty to warn: an id of a run or conversation is not a permission. Every function that takes one checks the owner, or says in its docs that the app has to.
