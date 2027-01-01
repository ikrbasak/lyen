# Answers from documents

An agent that searches a handbook, in which each team sees only its own pages.

The handbook is an HTML file. `html` turns it into Markdown without the navigation, and `createSearch` cuts it at the headings.

- The search finds words here, which needs no vectors. Pass an `embedder` and `vectors` too, and it also finds other words with the same meaning.
- The tool filters by the team of the session, so the model cannot ask for the pages of another one.
- `show` gives the model only the text of the hits.

## Output

```txt
A refund takes 5 days. If it is more than $100, a person is asked first.
```
