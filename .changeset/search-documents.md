---
'@lyen/rag': minor
---

First release: make documents searchable by meaning, by keywords, or by both, so that names and codes are found too. Cuts plain text and Markdown, replaces changed documents, names the page of a hit, filters by typed values, and can let a model sort the hits. A search is a dependency, so each tool decides what the current user may find. `embed` and `similarity` work on their own, without agents, with retries and an optional cache; a search embeds in the same way.
