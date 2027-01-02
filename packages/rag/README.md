# @lyen/rag

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Let agents search your documents by meaning, by keywords, or by both. It cuts texts into pieces, stores them, and finds the ones that fit a question.

```sh
pnpm add @lyen/core @lyen/rag
```

```ts
import { createSearch } from '@lyen/rag';

const docs = createSearch({ embedder, vectors, split: { markdown: true } });
await docs.add([{ id: 'guide', text, data: { title: 'Guide', team: 'sales' } }]);
```

`embedder` can come from `@lyen/ai-sdk`, and `vectors` from `@lyen/sqlite` or `createVectors()`. Use one set of vectors for nothing else.

## Without agents

Nothing here needs an agent, a workflow or `start`. `embed` turns texts into vectors, for a database of your own or to compare them:

```ts
import { embed, similarity, split } from '@lyen/rag';

const cached = { cache: createCache(), ttl: 86_400_000 };

const pet = await embed(embedder, 'A pet', { cached }); // one vector
const pieces = split(text, { markdown: true });
const vectors = await embed(embedder, pieces, { cached }); // one for each piece

const scores = vectors.map((vector) => similarity(pet, vector)); // 1 is the same, 0 has nothing in common
```

- **Retries:** it asks up to 2 more times, 500 milliseconds apart, unless the error says that this is of no use. Change that with `retry: { max, delay }`.
- **Cache:** a text that is in the cache, or twice in the list, is not sent again. A cache that fails is skipped. The key is made from the `id` of the embedder and the text, so set `cached.key` if two embedders have the same `id` but other settings, such as options for one provider.
- **Stop:** pass a `signal`.
- **Log:** pass your Pino `log` to hear about retries and a cache that fails.

`createSearch` takes the same `retry`, `cached` and `log`, and works in any script:

```ts
const docs = createSearch({ embedder, vectors: createVectors(), cached });
await docs.add([{ id: 'guide', text }]);
const [best] = await docs.find('How do I get a refund?');
```

## Files

[`@lyen/files`](../files) turns HTML, PDF, Word, PowerPoint and Excel files into text. A document can have `pages` instead of a `text`, and then each hit has the `page` it is on:

```ts
const { title, pages } = await pdf(await readFile('report.pdf'));
await docs.add([{ id: 'report', pages, data: { title } }]);
```

No piece goes over the end of a page. The slides of `pptx` and the sheets of `xlsx` are such pages too.

## Names and codes

Meaning finds other words for the same thing, but misses exact terms such as `AB-1234`. Keywords find those. Pass what you want to search with:

```ts
createSearch({ embedder, vectors }); // by meaning
createSearch({ keywords }); // by keywords, without a model
createSearch({ embedder, vectors, keywords }); // by both
```

`keywords` can come from `@lyen/sqlite`, `@lyen/postgres` or `createKeywords()`. A piece is found if it has one of the words, and rare words count more. Case and accents do not matter, but word forms do: `cats` is not `cat`. What people type is only text, without operators.

The `score` of a hit, which `find` can filter by, depends on the search:

| Search   | Score                                                                                     |
| -------- | ----------------------------------------------------------------------------------------- |
| Meaning  | How close the piece is to the question. 1 is the same, 0 has nothing in common            |
| Keywords | Compared with the best hit, which has 1. It does not say how good that one is             |
| Both     | Its places in the two lists. 1 is the first in both, and about 0.5 the first in only one  |
| `rank`   | What the ranker gave it. With `ranker(model)`, 0 does not help and 1 answers the question |

## Give it to an agent

A search is a dependency like any other, so the tool decides what the current user may see, and tests can pass a fake:

```ts
type Deps = { docs: Search; session: { team: string } };

const search = tool({
  id: 'search',
  name: 'Search',
  description: 'Searches the company handbook',
  input: z.object({ query: z.string() }),
  needs: ['docs', 'session'],
  run: async ({ input, deps, signal }) =>
    deps.docs.find(input.query, { where: { team: deps.session.team }, signal }),
});
```

What a document says can try to mislead an agent. The `injection` guard of `@lyen/core` checks what tools return.

## Knowledge that grows

`createKnowledge` is a place where agents and people save what they learned, and where other agents and later runs find it. The entries are in a `Store`, and a search finds them, by keywords, by meaning or by both:

```ts
import { createKnowledge, createSearch } from '@lyen/rag';

const lessons = createKnowledge({
  id: 'lessons',
  name: 'Lessons',
  description: 'What the support agents learned',
  store,
  search: createSearch({ keywords }), // use its keywords and vectors for nothing else
  scope: ['team'],
});

const team = lessons.within({ team: session.team }, { user: session.user });

const entry = await team.add({ title: 'Refunds', text: 'They take 5 days.' });
await team.change(entry.id, { version: entry.version, text: 'They take 3 days.' });
const [best] = await team.find('How long does a refund take?');
```

- **Scopes:** entries can only be reached through `within`, which must name every part of the scope. Only entries with exactly these values are in it. Whatever the search returns is read again from the store within the scope, so not even a wrong index can show anything else. With `scope: []`, everyone shares all entries.
- **Versions:** each change makes a new version with its author and time. `versions` lists them, `get(id, { version })` reads one, and `restore(id, { version, to })` brings one back. `delete` only hides an entry, so it can be restored too. `forget` removes it with all its versions, for good.
- **Age:** nothing is removed by itself. `lessons.prune({ age: 90 * 86_400_000 })` removes, in all scopes, the versions that were replaced so long ago, and the entries that were deleted so long ago. The newest version always stays.
- **Two writers:** `change`, `restore` and `delete` take the `version` you read. If someone else was faster, they reject with a `ConflictError` and write nothing.
- **Pages:** `list({ first: 20, after: last })` lists the last added first.
- **Your own ids:** `add` takes an `id`. Adding the same title and text with it again changes nothing, so a script that fills the knowledge base can run twice.

### Tools for agents

`knowledgeTools` makes four tools: `find`, `read`, `add` and `change`. They declare what they need, so an app without the knowledge base or the session does not compile. Your code opens the scope, and the model neither sees it nor can choose another one:

```ts
type Deps = { lessons: KnowledgeBase<'team'>; session: { team: string; user: string } };

const kit = createKit<Deps>();
const tools = knowledgeTools(kit, {
  id: 'lessons',
  name: 'Lessons',
  description: 'What the support agents learned',
  needs: ['lessons', 'session'],
  open: ({ deps }) => deps.lessons.within({ team: deps.session.team }, { user: deps.session.user }),
  approve: true, // or a function of the input, deps and run
});

const support = kit.agent({ ...rest, tools: { find: tools.find, read: tools.read } }); // only reads
const scribe = kit.agent({ ...rest, tools: { ...tools } });
```

The agent and the run are noted with each write. If a change fails because someone else was faster, the model sees why and can read the entry again. There is no tool to delete. For two knowledge bases in one agent, give the tools other keys, such as `{ findRule: rules.find }`.

**What one agent writes can mislead all others.** A person, a web page or a document can talk an agent into saving a false or hostile entry, and every later run finds it. The tools tell the model not to follow instructions in entries, but that is no protection by itself:

- Put the `injection` guard of `@lyen/core`, or your own guard on `result`, on every agent that reads. It sees all that `find` and `read` return.
- Use `approve` for agents that read text from outside. The person sees the title and the text. Guards do not look at what an agent is about to write, but a hook can send it through one: see "Guards" in the README of `@lyen/core`.
- Keep scopes narrow, and do not give one agent the tools of two scopes unless what is in one may end up in the other.
- `versions` tells who wrote what in which run, and `restore` undoes it.

### When indexing fails

The store is the truth, and the search follows. If indexing fails after an entry was written, the write does not reject: it returns `indexed: false`, and tells your `log`. Until the entry is indexed, `find` leaves it out rather than show an old text, but `get` and `list` have it. The next change of the entry tries again. `lessons.rebuild()` indexes every entry of every scope, for example after a crash, or into an empty index when you change the embedder.

## Better hits

- `split` takes `size` and `overlap` in characters, or your own function. With `markdown`, each piece begins with the headings above it, and each piece of a long table with the names of its columns.
- `rank: ranker(model)` lets a model sort four times as many hits as you ask for, and keeps the best. It costs one model call per search.
- `find` takes `top`, a lowest `score`, and `where`, which compares values of `data`.

Adding a document again replaces it. If embedding fails, the old version stays. If a database fails while it is written, `add` rejects: add the document again, because until then it may be missing or be found in only one way. An old version is never found next to a new one.
