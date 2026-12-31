import { hash } from '#src/agent/stable';
import type { Library, StoredSkill } from '#src/library/library';
import type { Active, Shelf, SkillVersion } from '#src/library/shelf';
import type { Logger } from '#src/service/log';
import type { Bag } from '#src/tool/exec';
import type { Tools } from '#src/tool/tools';

const cfg = {
  // Reads this many digits of a hash as a number below `range`.
  hash: { digits: 8, base: 16, range: 4_294_967_296 },
} as const;

// By a hash, so that every process decides the same.
async function pick(
  { active, trial }: Active,
  self: string,
  name: string,
  by: string,
): Promise<number | undefined> {
  if (active === undefined || !trial) {
    return active;
  }
  const { digits, base, range } = cfg.hash;
  const text = await hash([self, name, by]);
  return Number.parseInt(text.slice(0, digits), base) / range < trial.share
    ? trial.version
    : active;
}

type Source = {
  /** The id of the library. */
  readonly self: string;
  readonly tools: Tools<Bag>;
  readonly saved: Shelf;
  readonly log: Logger;
};

// Leaves out tools that are no longer in the code.
function build(
  { self, tools, log }: Source,
  name: string,
  text: SkillVersion,
): StoredSkill<Tools<Bag>> {
  const all = text.tools ?? [];
  const gone = all.filter((key) => !Object.hasOwn(tools, key));
  if (gone.length > 0) {
    log.warn({ skill: name, version: text.version, tools: gone }, 'A stored skill lost tools');
  }
  const kept = Object.entries(tools).filter(([key]) => all.includes(key));
  const parts = kept.map(([, tool]) => tool);
  return {
    id: `${self}/${name}`,
    name,
    description: text.description,
    instructions: text.instructions,
    tools: Object.fromEntries(kept),
    needs: [...new Set(parts.flatMap((tool) => tool.needs))],
    parts,
  };
}

/**
 * Chooses versions for runs, and turns what is stored into skills.
 *
 * @param source - The library, and where its skills are.
 * @returns The part of a library that agents use, and `need`, which rejects if a version is missing.
 */
export function chooser(source: Source): {
  readonly need: (name: string, version: number) => Promise<SkillVersion>;
} & Pick<Library<Tools<Bag>>, 'skills' | 'text'> {
  const { self, saved, log } = source;

  async function need(name: string, version: number): Promise<SkillVersion> {
    const text = await saved.get(name, version);
    if (!text) {
      throw new Error(`There is no version ${version} of "${name}" in "${self}"`);
    }
    return text;
  }

  // Reads a version that was chosen before, so a bad one must not end the run.
  async function find(name: string, version: number): Promise<SkillVersion | undefined> {
    const text = await saved.get(name, version);
    if (!text) {
      log.warn({ skill: name, version }, 'A stored skill cannot be read');
    }
    return text;
  }

  return {
    need,
    skills: async (
      { run, step },
      { by = run.id, pin = {} } = {},
    ): Promise<Readonly<Record<string, StoredSkill<Tools<Bag>>>>> => {
      const chosen = await step(async () => {
        const list = await saved.all();
        const found = await Promise.all(
          list.map(async (item) => [item.name, await pick(item, self, item.name, by)] as const),
        );
        await Promise.all(Object.entries(pin).map(async ([name, version]) => need(name, version)));
        return { ...Object.fromEntries(found), ...pin };
      });
      const all = await Promise.all(
        Object.entries(chosen).map(async ([name, version]) => {
          const text = version === undefined ? undefined : await find(name, version);
          return text ? [[name, build(source, name, text)] as const] : [];
        }),
      );
      return Object.fromEntries(all.flat());
    },
    text: async (
      { run, step },
      name,
      { by = run.id, pin: fixed } = {},
    ): Promise<string | undefined> => {
      const version = await step(async () => {
        if (fixed !== undefined) {
          await need(name, fixed);
          return fixed;
        }
        const active = await saved.active(name);
        return pick(active ?? {}, self, name, by);
      });
      const text = version === undefined ? undefined : await find(name, version);
      return text?.instructions;
    },
  };
}
