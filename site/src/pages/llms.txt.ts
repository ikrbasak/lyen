import type { APIRoute } from 'astro';
import { address, pages } from '#src/text';

const about = `# Lyen

> A TypeScript framework for AI agents and workflows. Tools declare the clients they need in \`needs\`, and \`start\` does not compile until it gets all of them.

Lyen is in early alpha. Packages are named \`@lyen/<name>\`, and \`@lyen/core\` is the one that every app needs. Zod and ArkType are the supported validators, and a Pino logger is required.

- [All guides in one file](https://ikrbasak.github.io/lyen/llms-full.txt)
- [The whole reference in one file](https://ikrbasak.github.io/lyen/llms-reference.txt)
- [How Lyen looks and sounds](https://ikrbasak.github.io/lyen/brand.md)
`;

// A list of all pages, as described at https://llmstxt.org.
export const GET: APIRoute = async () => {
  const groups = await pages();
  const lists = groups.map(({ label, pages: list }) => {
    const lines = list.map(
      (page) => `- [${page.data.title}](${address(page)}): ${page.data.description ?? ''}`,
    );
    return `## ${label}\n\n${lines.join('\n')}\n`;
  });
  return new Response([about, ...lists].join('\n'));
};
