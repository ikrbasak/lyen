type Link = { readonly slug: string } | { readonly label: string; readonly link: string };

type Group = {
  readonly label: string;
  readonly collapsed?: boolean;
  readonly items: Link[];
};

type Folder = {
  readonly label: string;
  readonly collapsed: boolean;
  readonly items: [{ readonly autogenerate: { readonly directory: string } }];
};

/** A part of the site with a tab of its own and its own sidebar. */
export type Section = {
  readonly label: string;
  /** Where its tab leads. */
  readonly home: string;
  readonly items: (Group | Folder)[];
};

function group(label: string, place: string, names: readonly string[]): Group {
  return {
    label,
    items: names.map((name) => ({ slug: `${place}/${name}` })),
  };
}

function folder(name: string): Folder {
  return {
    label: `@lyen/${name}`,
    collapsed: true,
    items: [{ autogenerate: { directory: `reference/${name}` } }],
  };
}

/** All sections, in the order of the tabs. */
export const sections: readonly Section[] = [
  {
    label: 'Guide',
    home: 'start/introduction',
    items: [
      group('Start', 'start', ['introduction', 'quickstart', 'dependencies', 'packages']),
      group('Agents', 'agents', [
        'tools',
        'agents',
        'models',
        'output',
        'streaming',
        'people',
        'subagents',
        'background',
        'many-tools',
        'skills',
        'guards',
        'hooks',
        'goals',
        'files',
        'limits',
      ]),
      group('Workflows', 'workflows', ['workflows', 'graphs', 'events', 'queue', 'recovery']),
      group('Memory and knowledge', 'memory', [
        'memory',
        'conversations',
        'long-runs',
        'search',
        'knowledge',
      ]),
      group('Connect', 'connect', [
        'browser-chat',
        'chat-platforms',
        'mcp',
        'a2a',
        'acp',
        'voice',
        'sandbox',
        'browser',
      ]),
      group('Quality', 'quality', ['evals', 'live']),
      group('Production', 'production', [
        'storage',
        'server',
        'security',
        'history',
        'tracing',
        'health',
        'cleaning',
      ]),
      group('Project', 'project', ['scope', 'agents']),
    ],
  },
  {
    label: 'Examples',
    home: 'examples',
    items: [
      {
        label: 'Examples',
        collapsed: false,
        items: [{ autogenerate: { directory: 'examples' } }],
      },
    ],
  },
  {
    label: 'Reference',
    home: 'reference/core',
    items: [
      'core',
      'ai-sdk',
      'sqlite',
      'postgres',
      'redis',
      'rag',
      'files',
      'skills',
      'evals',
      'otel',
      'sandbox',
      'browser',
      'chat',
      'voice',
      'mcp',
      'a2a',
      'acp',
    ].map((name) => folder(name)),
  },
];

/**
 * Finds the name of the group that a page is in.
 *
 * @param id - The id of the page, such as `agents/tools`.
 * @returns What the sidebar says above it.
 */
export function part(id: string): string {
  const all = sections.flatMap(({ items }) => items);
  const found = all.find(({ items }) =>
    items.some((item) =>
      'autogenerate' in item
        ? id === item.autogenerate.directory || id.startsWith(`${item.autogenerate.directory}/`)
        : 'slug' in item && item.slug === id,
    ),
  );
  return found?.label ?? 'Lyen';
}

// Parts of an address that people shorten or guess.
const short = {
  docs: 'start/introduction',
  guide: 'start/introduction',
  guides: 'start/introduction',
  'getting-started': 'start/quickstart',
  quickstart: 'start/quickstart',
  api: 'reference/core',
  reference: 'reference/core',
};

/** Where the addresses without a page lead: a folder leads to its first page. */
export const redirects: Record<string, string> = Object.fromEntries(
  [
    ...sections.flatMap(({ items }) =>
      items.flatMap(({ items: [first] }) =>
        first !== undefined && 'slug' in first
          ? [[first.slug.split('/')[0] ?? '', first.slug]]
          : [],
      ),
    ),
    ...Object.entries(short),
  ].map(([from = '', to = '']) => [`/${from}`, `/lyen/${to}/`]),
);
