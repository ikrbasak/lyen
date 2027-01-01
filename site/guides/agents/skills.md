---
title: Skills
description: Instructions with their own tools, which an agent loads only when it needs them.
words: skill, SKILL.md, library, prompt management, prompt versions, a/b test
---

An agent that knows everything from the start reads a long text with each request. A skill is a part of that text, with the tools for it. The model always sees the description, and reads the rest when it fits.

```ts
const refunds = skill({
  id: 'refunds',
  name: 'Refunds',
  description: 'How to refund an order. Use when a customer wants money back.',
  instructions: 'Find the order first. Never refund more than was paid.',
  tools: { refund },
});

const support = agent({ ...rest, tools: { order }, skills: { refunds } });
```

The model can call `refund` only once it has loaded the skill. What a skill needs is added to the needs of the agent, as always.

## Skills in files

`@lyen/skills` reads folders with a `SKILL.md`, the format that coding agents use too:

```sh
pnpm add @lyen/skills
```

```ts
import { readSkill, readSkills } from '@lyen/skills';

const helper = agent({ ...rest, skills: await readSkills('skills') });
```

```md title="skills/refunds/SKILL.md"
---
name: refunds
description: How to refund an order. Use when a customer wants the money back.
---

Be fair. Read `docs/limits.md` before you promise anything.
```

The agent can read the other files of the folder when the text mentions them.

### Add tools

{{skills#Add tools|loose}}

## Skills that change without a release

{{core#Skills that change without a release|loose}}
