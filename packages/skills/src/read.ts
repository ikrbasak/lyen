import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Skill } from '@lyen/core';
import { parse } from 'yaml';
import { reader } from '#src/file';
import type { FileTool } from '#src/file';

/** A skill from a folder. It needs nothing from an app until you add tools that do. */
export type FileSkill = {
  /** The whole text of `SKILL.md` below its header. */
  readonly instructions: string;
  /** A tool that reads the other files of the folder, if there are any. */
  readonly tools: Readonly<Record<string, FileTool>>;
} & Omit<Skill<Record<never, never>, never>, 'instructions' | 'tools'>;

const main = 'SKILL.md';

type Head = { readonly name: string; readonly description: string };

function ishead(value: unknown): value is Head {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value.name) &&
    'description' in value &&
    typeof value.description === 'string' &&
    value.description.trim() !== ''
  );
}

function split(text: string, file: string): { readonly head: Head; readonly body: string } {
  const found = /^\uFEFF?---\r?\n(?<head>[\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)(?<body>[\s\S]*)$/u.exec(
    text,
  );
  const head: unknown = parse(found?.groups?.head ?? '');
  if (!ishead(head)) {
    throw new Error(
      `${file} must begin with a header that has a \`name\` in lowercase with hyphens, and a \`description\``,
    );
  }
  return { head, body: (found?.groups?.body ?? '').trim() };
}

// The other files of a skill. Links are left out, because they can lead anywhere.
async function others(dir: string): Promise<readonly string[]> {
  const list = await readdir(dir, { recursive: true, withFileTypes: true });
  return list
    .filter((item) => item.isFile())
    .map((item) => path.relative(dir, path.join(item.parentPath, item.name)))
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file !== main && !file.split('/').some((part) => part.startsWith('.')))
    .toSorted();
}

/**
 * Reads one skill from a folder with a `SKILL.md`. Its header needs a `name`
 * and a `description`. The agent can read the other files of the folder, but
 * nothing runs them. Rejects if the file is missing or its header is invalid.
 *
 * @param dir - The folder of the skill.
 * @returns The skill, ready for an agent or for `skill`, which adds tools.
 *
 * @example
 * ```ts
 * const file = await readSkill("skills/refunds");
 * const refunds = skill({ ...file, tools: { ...file.tools, refund } });
 * ```
 */
export async function readSkill(dir: string): Promise<FileSkill> {
  const file = path.join(dir, main);
  const { head, body } = split(await readFile(file, 'utf8'), file);
  const { name, description } = head;
  const files = await others(dir);
  const tool = reader(name, dir, files);
  const list = `Read these files with the tool \`${tool.id}\` when you need them:\n${files.map((item) => `- ${item}`).join('\n')}`;
  const some = files.length > 0;
  return {
    id: name,
    name,
    description,
    needs: [],
    instructions: some ? `${body}\n\n${list}` : body,
    tools: some ? { [tool.id]: tool } : {},
    parts: some ? [tool] : [],
  };
}

/**
 * Reads every skill in a folder of skills. Folders without a `SKILL.md` are
 * skipped. Rejects if a header is invalid, or two skills have the same name.
 *
 * @param dir - The folder that has a folder for each skill.
 * @returns The skills by name.
 *
 * @example
 * ```ts
 * const support = agent({ ...rest, skills: await readSkills("skills") });
 * ```
 */
export async function readSkills(dir: string): Promise<Readonly<Record<string, FileSkill>>> {
  const list = await readdir(dir, { withFileTypes: true });
  const dirs = list.filter((item) => !item.isFile()).map((item) => path.join(dir, item.name));
  const found = await Promise.all(
    dirs.map(async (item) => {
      const names = await readdir(item);
      return names.includes(main) ? [item] : [];
    }),
  );
  const skills = await Promise.all(
    found
      .flat()
      .toSorted()
      .map(async (item) => readSkill(item)),
  );
  const res = Object.fromEntries(skills.map((skill) => [skill.name, skill]));
  if (Object.keys(res).length < skills.length) {
    throw new Error(`Two skills in ${dir} have the same name`);
  }
  return res;
}
