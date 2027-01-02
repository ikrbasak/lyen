# @lyen/skills

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Load the skills of a Lyen agent from `SKILL.md` files, in the [Agent Skills](https://agentskills.io) format that Claude Code and others use.

```sh
pnpm add @lyen/core @lyen/skills
```

```ts
import { readSkills } from '@lyen/skills';

const support = agent({
  id: 'support',
  name: 'Support',
  description: 'Helps customers',
  model,
  instructions: 'Help the customer.',
  skills: await readSkills('skills'),
});
```

Each skill is a folder with a `SKILL.md`, whose header has a `name` and a `description`:

```md
---
name: refunds
description: How to refund an order. Use when a customer wants the money back.
---

Be fair. Read `docs/limits.md` before you promise anything.
```

The model sees only the descriptions until it loads a skill. It can then read the other files of the folder, but nothing runs them. Hidden files and links are left out.

## Add tools

```ts
import { readSkill } from '@lyen/skills';

const file = await readSkill('skills/refunds');
const refunds = skill({ ...file, tools: { ...file.tools, refund } });
```

The needs of `refund` then reach `start`, as with any other skill.

Skills are instructions that your agent follows, so read the ones you did not write.
