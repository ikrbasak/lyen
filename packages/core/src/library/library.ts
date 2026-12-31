import type { BeginSetup } from '#src/agent/setup';
import type { Skill } from '#src/agent/skill';
import { chooser } from '#src/library/choose';
import { shelf } from '#src/library/shelf';
import type { Active, SkillInfo, SkillText, SkillVersion } from '#src/library/shelf';
import type { Logger } from '#src/service/log';
import type { Store } from '#src/service/store';
import type { Bag } from '#src/tool/exec';
import type { Needs, Tools } from '#src/tool/tools';

/** What {@link createLibrary} takes. */
export type LibraryOptions<TTools extends Tools<never>> = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Where the skills are kept. Whoever can write to it controls what agents are told. */
  readonly store: Store;
  /** The tools that stored skills can name. */
  readonly tools?: TTools;
  /** Your Pino logger. It hears of stored skills that cannot be used. */
  readonly log: Logger;
};

/** A skill that was read from a {@link Library}. */
export type StoredSkill<TTools extends Tools<never>> = {
  readonly instructions: string;
  readonly tools: Readonly<Record<string, TTools[keyof TTools]>>;
  readonly needs: readonly Needs<TTools>[];
} & Omit<Skill<Record<never, never>, never>, 'instructions' | 'tools' | 'needs'>;

/** What the functions of an agent that run once pass on, such as `extra`. */
export type LibraryContext = Pick<BeginSetup<never>, 'run' | 'step'>;

/**
 * Skills that are kept in a store and can change while an app runs. Returned by
 * {@link createLibrary}. All methods reject if the store fails.
 *
 * @example
 * ```ts
 * const version = await library.save("refunds", { description, instructions }, "Shorter");
 * await library.activate("refunds", version);
 * ```
 */
export type Library<TTools extends Tools<never>> = {
  /**
   * Adds a version of a skill and returns its number. Nobody gets it before
   * `activate`. Rejects if it names a tool that the library does not have, or
   * if the name is not in lowercase with hyphens.
   */
  readonly save: (name: string, text: SkillText, note?: string) => Promise<number>;
  /** Reads the newest version, or an earlier one. Rejects if there is none. */
  readonly read: (name: string, opts?: { readonly version?: number }) => Promise<SkillVersion>;
  /** Lists the versions of a skill, oldest first. */
  readonly versions: (name: string) => Promise<readonly SkillInfo[]>;
  /** Lists all skills, with what is in use of each. */
  readonly list: () => Promise<readonly (Active & { readonly name: string })[]>;
  /**
   * Gives new runs this version. To go back, activate an older one. `trial`
   * gives a share of them another version, and ends with the next `activate`.
   */
  readonly activate: (name: string, version: number, opts?: Pick<Active, 'trial'>) => Promise<void>;
  /** Takes a skill out of use, and keeps its versions. */
  readonly deactivate: (name: string) => Promise<void>;
  /**
   * Reads the skills for one run, for the `extra` of an agent. The choice of
   * versions is saved with the run. `by` decides who is in a trial, such as a
   * user, and is the run by default. `pin` fixes versions, active or not. A
   * skill that is stored wrongly is left out, and so is a tool that is gone;
   * both are logged.
   */
  readonly skills: (
    ctx: LibraryContext,
    opts?: {
      readonly by?: string | undefined;
      readonly pin?: Readonly<Record<string, number>>;
    },
  ) => Promise<Readonly<Record<string, StoredSkill<TTools>>>>;
  /**
   * Reads the instructions of one entry, for the `instructions` of an agent, or
   * `undefined` if none is in use. Versions are chosen and kept as for `skills`.
   */
  readonly text: (
    ctx: LibraryContext,
    name: string,
    opts?: { readonly by?: string | undefined; readonly pin?: number },
  ) => Promise<string | undefined>;
} & Pick<LibraryOptions<TTools>, 'id' | 'name' | 'description'>;

function brief({ version, time, note }: SkillVersion): SkillInfo {
  return note === undefined ? { version, time } : { version, time, note };
}

function check(self: string, name: string, text: SkillText, tools: Tools<Bag>): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name)) {
    throw new Error(`The name of a skill must be in lowercase with hyphens, unlike "${name}"`);
  }
  for (const key of ['description', 'instructions'] as const) {
    if (text[key].trim() === '') {
      throw new Error(`Skill "${name}" needs ${key}`);
    }
  }
  const strange = (text.tools ?? []).filter((tool) => !Object.hasOwn(tools, tool));
  if (strange.length > 0) {
    throw new Error(
      `Skill "${name}" names tools that "${self}" does not have: ${strange.join(', ')}`,
    );
  }
}

/**
 * Keeps skills in a store, with every version of them, so that they can change
 * without a new release. A stored skill is text and names of tools that you
 * register here: never code. A run that has begun keeps its versions, also
 * after a crash.
 *
 * Whoever can write to the store controls what the agent is told, and which of
 * these tools it is offered. Check who may call `save` and `activate`, and give
 * tools that can do harm an `approve`.
 *
 * It keeps instructions of agents too, with `text`. Use a library of their own
 * for them, or the agent also gets them as skills.
 *
 * @param opts - Where the skills are kept, and the tools they can name.
 * @returns The library.
 *
 * @example
 * ```ts
 * const library = createLibrary({
 *   id: "support",
 *   name: "Support",
 *   description: "What the support agent knows",
 *   store,
 *   tools: { refund },
 *   log,
 * });
 * const support = agent({
 *   ...rest,
 *   needs: ["shop"],
 *   extra: async (ctx) => ({ skills: await library.skills(ctx, { by: ctx.input.user }) }),
 * });
 * ```
 */
// Two signatures, because the compiler cannot link a stored name to a tool.
export function createLibrary<TTools extends Tools<never> = Record<never, never>>(
  opts: LibraryOptions<TTools>,
): Library<TTools>;
export function createLibrary(opts: LibraryOptions<Tools<Bag>>): Library<Tools<Bag>> {
  const { id: self, name: title, description: about, store, tools = {} } = opts;
  const log = opts.log.child({ library: self });
  const saved = shelf(store, self, log);

  const { need, skills, text: words } = chooser({ self, tools, saved, log });

  const res: Library<Tools<Bag>> = {
    id: self,
    name: title,
    description: about,
    save: async (name, text, note) => {
      check(self, name, text, tools);
      const { description, instructions, tools: names } = text;
      return saved.put(name, { description, instructions, ...(names && { tools: names }) }, note);
    },
    read: async (name, { version } = {}) => {
      const text = version === undefined ? await saved.last(name) : await need(name, version);
      if (!text) {
        throw new Error(`There is no skill "${name}" in "${self}"`);
      }
      return text;
    },
    versions: async (name) => {
      const list = await saved.versions(name);
      return list.map((item) => brief(item));
    },
    list: async () => saved.all(),
    activate: async (name, version, { trial } = {}) => {
      await need(name, version);
      if (trial) {
        await need(name, trial.version);
        if (!(trial.share >= 0 && trial.share <= 1)) {
          throw new RangeError('The share of a trial must be between 0 and 1');
        }
      }
      await saved.use(name, { active: version, ...(trial && { trial }) });
    },
    deactivate: async (name) => {
      if (!(await saved.last(name))) {
        throw new Error(`There is no skill "${name}" in "${self}"`);
      }
      await saved.use(name, {});
    },
    skills,
    text: words,
  };
  return res;
}
